import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Farm from '../models/Farm.js';

export const protect = async (req, res, next) => {
    try {
        let token;
        if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
            token = req.headers.authorization.split(' ')[1];
        }

        if (!token) {
            return res.status(401).json({ success: false, message: 'Not authorized, token missing' });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.id);

        if (!user) {
            return res.status(401).json({ success: false, message: 'User no longer exists' });
        }

        req.user = user;

        // Resolve active farm from header (useful when switching farms on web/mobile) or user profile
        const targetFarmId = req.headers['x-farm-id'] || user.activeFarmId;

        if (targetFarmId) {
            const farm = await Farm.findById(targetFarmId);
            if (!farm) {
                return res.status(404).json({ success: false, message: 'Active farm not found' });
            }

            const member = farm.members.find((m) => m.userId.toString() === user._id.toString());
            if (!member) {
                return res.status(403).json({ success: false, message: 'You do not have access to this farm' });
            }

            req.farmId = farm._id;
            req.farmRole = member.role;
        }

        next();
    } catch (error) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token' });
    }
};

// Restrict routes by role (e.g., restrictRoles('OWNER', 'MANAGER'))
export const restrictRoles = (...allowedRoles) => {
    return (req, res, next) => {
        if (!req.farmRole || !allowedRoles.includes(req.farmRole)) {
            return res.status(403).json({
                success: false,
                message: `Role '${req.farmRole}' is not permitted to perform this action`
            });
        }
        next();
    };
};
