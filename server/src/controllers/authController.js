import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Farm from '../models/Farm.js';
import FarmSettings from '../models/FarmSettings.js';

const signToken = (userId) => {
    return jwt.sign({ id: userId }, process.env.JWT_SECRET, {
        expiresIn: process.env.JWT_EXPIRES_IN || '30d'
    });
};

// 1. REGISTER OWNER + INITIALIZE FARM & SETTINGS
export const registerOwner = async (req, res, next) => {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const { name, phone, email, password, farmName, location } = req.body;

        const existingUser = await User.findOne({ phone }).session(session);
        if (existingUser) {
            throw Object.assign(new Error('Phone number already registered'), { statusCode: 400 });
        }

        const [user] = await User.create([{ name, phone, email, password }], { session });

        const [farm] = await Farm.create([{
            name: farmName || `${name}'s Dairy Farm`,
            location: location || '',
            ownerId: user._id,
            members: [{ userId: user._id, role: 'OWNER' }]
        }], { session });

        // Create default lifecycle & gestation thresholds for this farm
        await FarmSettings.create([{ farmId: farm._id }], { session });

        user.activeFarmId = farm._id;
        await user.save({ session });

        await session.commitTransaction();

        const token = signToken(user._id);
        res.status(201).json({
            success: true,
            token,
            user: { id: user._id, name: user.name, phone: user.phone, activeFarmId: farm._id },
            farm: { id: farm._id, name: farm.name, role: 'OWNER' }
        });
    } catch (err) {
        await session.abortTransaction();
        next(err);
    } finally {
        session.endSession();
    }
};

// 2. LOGIN (PHONE + PASSWORD)
export const login = async (req, res, next) => {
    try {
        const { phone, password } = req.body;
        if (!phone || !password) {
            return res.status(400).json({ success: false, message: 'Phone and password are required' });
        }

        const user = await User.findOne({ phone }).select('+password');
        if (!user || !(await user.matchPassword(password))) {
            return res.status(401).json({ success: false, message: 'Invalid phone number or password' });
        }

        // Fetch all farms this user has access to
        const farms = await Farm.find({ 'members.userId': user._id }).select('name location members');
        const formattedFarms = farms.map((f) => {
            const member = f.members.find((m) => m.userId.toString() === user._id.toString());
            return { id: f._id, name: f.name, location: f.location, role: member.role };
        });

        const token = signToken(user._id);

        res.json({
            success: true,
            token,
            user: {
                id: user._id,
                name: user.name,
                phone: user.phone,
                activeFarmId: user.activeFarmId
            },
            farms: formattedFarms
        });
    } catch (err) {
        next(err);
    }
};

// 3. GET CURRENT USER & ACTIVE FARM CONTEXT (/me)
export const getMe = async (req, res, next) => {
    try {
        const farms = await Farm.find({ 'members.userId': req.user._id }).select('name location members');
        const formattedFarms = farms.map((f) => {
            const member = f.members.find((m) => m.userId.toString() === req.user._id.toString());
            return { id: f._id, name: f.name, location: f.location, role: member.role };
        });

        res.json({
            success: true,
            user: {
                id: req.user._id,
                name: req.user.name,
                phone: req.user.phone,
                activeFarmId: req.farmId
            },
            role: req.farmRole,
            farms: formattedFarms
        });
    } catch (err) {
        next(err);
    }
};

// 4. ADD WORKER / FAMILY MEMBER / VET TO FARM (OWNER/MANAGER ONLY)
export const addFarmMember = async (req, res, next) => {
    try {
        const { name, phone, password, role } = req.body;

        let user = await User.findOne({ phone });
        if (!user) {
            user = await User.create({
                name,
                phone,
                password: password || 'farm1234', // Temporary password for worker
                activeFarmId: req.farmId
            });
        }

        const farm = await Farm.findById(req.farmId);
        const alreadyMember = farm.members.some((m) => m.userId.toString() === user._id.toString());
        if (alreadyMember) {
            return res.status(400).json({ success: false, message: 'User is already a member of this farm' });
        }

        farm.members.push({ userId: user._id, role: role || 'WORKER' });
        await farm.save();

        res.status(201).json({
            success: true,
            message: `${user.name} added to farm as ${role || 'WORKER'}`,
            member: { id: user._id, name: user.name, phone: user.phone, role: role || 'WORKER' }
        });
    } catch (err) {
        next(err);
    }
};
