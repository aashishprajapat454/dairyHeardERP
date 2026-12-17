import Cow from '../models/cow.js';
import BreedingRecord from '../models/BreedingRecord.js';
import TimelineEvent from '../models/TimelineEvent.js';
import FarmSettings from '../models/FarmSettings.js';

const addDays = (date, days) => {
  const result = new Date(date);
  result.setDate(result.getDate() + days);
  return result;
};

// 1. GET HERD LIST WITH FILTERS & SEARCH
export const getHerdList = async (req, res, next) => {
  try {
    const { lifeStage, lactationStatus, reproStatus, status, search } = req.query;

    const filter = {
      farmId: req.farmId,
      status: status || 'ACTIVE'
    };

    if (lifeStage) filter.lifeStage = lifeStage;
    if (lactationStatus) filter.lactationStatus = lactationStatus;
    if (reproStatus) filter.reproStatus = reproStatus;

    if (search) {
      filter.$or = [
        { tagNumber: { $regex: search, $options: 'i' } },
        { name: { $regex: search, $options: 'i' } }
      ];
    }
    const animals = await Cow.find(filter).sort({ createdAt: -1 });

    res.json({
      success: true,
      count: animals.length,
      animals
    });
  } catch (err) {
    next(err);
  }
};

// 2. LOG AI / NATURAL SERVICE
export const recordInsemination = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { serviceType, serviceDate, sireInfo, sireBreed, technicianName, notes } = req.body;

    const animal = await Cow.findOne({ _id: id, farmId: req.farmId, status: 'ACTIVE' });
    if (!animal) {
      return res.status(404).json({ success: false, message: 'Animal not found' });
    }
    if (animal.sex !== 'FEMALE' || animal.lifeStage === 'CALF') {
      return res.status(400).json({ success: false, message: 'Only adult cows or heifers can be inseminated' });
    }

    const sDate = serviceDate ? new Date(serviceDate) : new Date();
    const heatCheckDate = addDays(sDate, 21);
    const pdDueDate = addDays(sDate, 50);

    const record = await BreedingRecord.create({
      farmId: req.farmId,
      cowId: animal._id,
      serviceType: serviceType || 'AI',
      serviceDate: sDate,
      sireInfo,
      sireBreed,
      technicianName,
      heatCheckDate,
      pdDueDate,
      notes,
      createdBy: req.user._id
    });

    animal.reproStatus = 'INSEMINATED';
    await animal.save();

    await TimelineEvent.create({
      farmId: req.farmId,
      cowId: animal._id,
      eventType: 'AI_BREEDING',
      eventDate: sDate,
      title: `${serviceType || 'AI'} recorded (Sire: ${sireInfo})`,
      description: `21-day heat check: ${heatCheckDate.toDateString()} | PD due: ${pdDueDate.toDateString()}`,
      metadata: { breedingId: record._id, sireInfo, heatCheckDate, pdDueDate },
      createdBy: req.user._id
    });

    res.status(201).json({ success: true, record, animal });
  } catch (err) {
    next(err);
  }
};

// 3. RECORD PREGNANCY DIAGNOSIS (PD CHECK)
export const recordPregnancyCheck = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { breedingId, isPregnant, pdDate, notes } = req.body;

    const animal = await Cow.findOne({ _id: id, farmId: req.farmId });
    if (!animal) {
      return res.status(404).json({ success: false, message: 'Animal not found' });
    }

    // Find specific breeding record or latest PENDING record for this cow
    const breedingRecord = breedingId
      ? await BreedingRecord.findOne({ _id: breedingId, cowId: animal._id })
      : await BreedingRecord.findOne({ cowId: animal._id, pdStatus: 'PENDING' }).sort({ serviceDate: -1 });

    if (!breedingRecord) {
      return res.status(404).json({ success: false, message: 'No pending AI/service record found for PD check' });
    }

    const settings = await FarmSettings.findOne({ farmId: req.farmId });
    const gestationDays = settings?.gestationDays || 283;
    const dryOffDays = settings?.dryOffBeforeCalvingDays || 60;
    const checkDate = pdDate ? new Date(pdDate) : new Date();

    breedingRecord.pdDate = checkDate;
    breedingRecord.notes = notes || breedingRecord.notes;

    if (isPregnant) {
      const expectedCalvingDate = addDays(breedingRecord.serviceDate, gestationDays);
      const expectedDryOffDate = addDays(expectedCalvingDate, -dryOffDays);

      breedingRecord.pdStatus = 'PREGNANT';
      breedingRecord.expectedCalvingDate = expectedCalvingDate;
      breedingRecord.expectedDryOffDate = expectedDryOffDate;

      animal.reproStatus = 'PREGNANT';
      animal.expectedCalvingDate = expectedCalvingDate;

      await TimelineEvent.create({
        farmId: req.farmId,
        cowId: animal._id,
        eventType: 'PREGNANCY_CHECK',
        eventDate: checkDate,
        title: 'Pregnancy Confirmed (PD Positive)',
        description: `Expected calving: ${expectedCalvingDate.toDateString()} | Dry-off target: ${expectedDryOffDate.toDateString()}`,
        metadata: { breedingId: breedingRecord._id, expectedCalvingDate, expectedDryOffDate },
        createdBy: req.user._id
      });
    } else {
      breedingRecord.pdStatus = 'NOT_PREGNANT';
      animal.reproStatus = 'OPEN';
      animal.expectedCalvingDate = null;

      await TimelineEvent.create({
        farmId: req.farmId,
        cowId: animal._id,
        eventType: 'PREGNANCY_CHECK',
        eventDate: checkDate,
        title: 'Pregnancy Check Negative (Open)',
        description: notes || 'Watch for next heat cycle.',
        metadata: { breedingId: breedingRecord._id },
        createdBy: req.user._id
      });
    }

    await Promise.all([breedingRecord.save(), animal.save()]);

    res.json({ success: true, breedingRecord, animal });
  } catch (err) {
    next(err);
  }
};

// 4. MARK COW AS DRY (60 DAYS BEFORE CALVING)
export const markCowDry = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { dryDate, notes } = req.body;

    const animal = await Cow.findOne({ _id: id, farmId: req.farmId });
    if (!animal || animal.lifeStage !== 'COW') {
      return res.status(400).json({ success: false, message: 'Only milking cows can be dried off' });
    }

    const dDate = dryDate ? new Date(dryDate) : new Date();
    animal.lactationStatus = 'DRY';
    await animal.save();

    await TimelineEvent.create({
      farmId: req.farmId,
      cowId: animal._id,
      eventType: 'DRY_OFF',
      eventDate: dDate,
      title: 'Cow Dried Off (Rest Period)',
      description: notes || 'Shifted to dry cow ration before calving.',
      createdBy: req.user._id
    });

    res.json({ success: true, animal });
  } catch (err) {
    next(err);
  }
};
