import cron from 'node-cron';
import Cow from '../models/cow.js';
import FarmSettings from '../models/FarmSettings.js';
import TimelineEvent from '../models/TimelineEvent.js';

export function startLifecycleCron() {
  // Runs daily at 00:05 AM
  cron.schedule('5 0 * * *', async () => {
    try {
      const calves = await Cow.find({ status: 'ACTIVE', lifeStage: 'CALF' });

      for (const calf of calves) {
        const settings = await FarmSettings.findOne({ farmId: calf.farmId });
        const heiferThreshold = settings?.heiferStartDays || 180;

        if (calf.ageInDays >= heiferThreshold) {
          const nextStage = calf.sex === 'FEMALE' ? 'HEIFER' : 'BULL_YOUNGSTOCK';
          calf.lifeStage = nextStage;
          if (nextStage === 'HEIFER') calf.reproStatus = 'OPEN';
          await calf.save();

          await TimelineEvent.create({
            farmId: calf.farmId,
            cowId: calf._id,
            eventType: 'STAGE_SHIFT',
            eventDate: new Date(),
            title: `Auto-shifted from Calf to ${nextStage === 'HEIFER' ? 'Heifer' : 'Young Bull'}`,
            description: `Reached ${calf.ageInDays} days of age (threshold: ${heiferThreshold} days).`
          });
        }
      }
      console.log(`[LifecycleCron] Checked ${calves.length} calves at ${new Date().toISOString()}`);
    } catch (error) {
      console.error('[LifecycleCron] Error:', error);
    }
  });
}
