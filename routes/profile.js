import express from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// Configure multer for profile image uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        const uploadDir = 'uploads/profiles';
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'profile-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({
    storage: storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB limit
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);

        if (extname && mimetype) {
            return cb(null, true);
        } else {
            cb(new Error('Only image files are allowed!'));
        }
    }
});

// All routes require authentication
router.use(authMiddleware);

// Get current user profile
router.get('/', async (req, res) => {
    try {
        console.log('Fetching profile for user ID:', req.user.id);
        const [users] = await db.query(
            'SELECT id, username, full_name, profile_image, created_at FROM users WHERE id = ?',
            [req.user.id]
        );

        console.log('User found:', users.length > 0 ? 'Yes' : 'No');

        if (users.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        res.json({
            success: true,
            data: users[0]
        });
    } catch (error) {
        console.error('Get profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch profile'
        });
    }
});

// Update profile (name and/or username)
router.put('/', async (req, res) => {
    try {
        const { full_name, username } = req.body;

        if (!full_name || !username) {
            return res.status(400).json({
                success: false,
                message: 'Full name and username are required'
            });
        }

        // Check if username is already taken by another user
        const [existingUser] = await db.query(
            'SELECT id FROM users WHERE username = ? AND id != ?',
            [username, req.user.id]
        );

        if (existingUser.length > 0) {
            return res.status(400).json({
                success: false,
                message: 'Username is already taken'
            });
        }

        await db.query(
            'UPDATE users SET full_name = ?, username = ? WHERE id = ?',
            [full_name, username, req.user.id]
        );

        res.json({
            success: true,
            message: 'Profile updated successfully',
            user: { full_name, username }
        });
    } catch (error) {
        console.error('Update profile error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update profile'
        });
    }
});

// Upload profile image
router.post('/upload-image', upload.single('image'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({
                success: false,
                message: 'No image file provided'
            });
        }

        const imagePath = `/uploads/profiles/${req.file.filename}`;

        // Get old image path to delete it
        const [users] = await db.query(
            'SELECT profile_image FROM users WHERE id = ?',
            [req.user.id]
        );

        // Update database with new image path
        await db.query(
            'UPDATE users SET profile_image = ? WHERE id = ?',
            [imagePath, req.user.id]
        );

        // Delete old image if exists
        if (users[0] && users[0].profile_image) {
            const oldImagePath = path.join(process.cwd(), users[0].profile_image);
            if (fs.existsSync(oldImagePath)) {
                fs.unlinkSync(oldImagePath);
            }
        }

        res.json({
            success: true,
            message: 'Profile image uploaded successfully',
            data: { profile_image: imagePath }
        });
    } catch (error) {
        console.error('Upload image error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to upload image'
        });
    }
});

// Change password
router.put('/password', async (req, res) => {
    try {
        const { current_password, new_password } = req.body;

        if (!current_password || !new_password) {
            return res.status(400).json({
                success: false,
                message: 'Current password and new password are required'
            });
        }

        if (new_password.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'New password must be at least 6 characters'
            });
        }

        // Get current password hash
        const [users] = await db.query(
            'SELECT password_hash FROM users WHERE id = ?',
            [req.user.id]
        );

        if (users.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        // Verify current password
        const isValid = await bcrypt.compare(current_password, users[0].password_hash);
        if (!isValid) {
            return res.status(401).json({
                success: false,
                message: 'Current password is incorrect'
            });
        }

        // Hash new password
        const salt = await bcrypt.genSalt(10);
        const newPasswordHash = await bcrypt.hash(new_password, salt);

        // Update password
        await db.query(
            'UPDATE users SET password_hash = ? WHERE id = ?',
            [newPasswordHash, req.user.id]
        );

        res.json({
            success: true,
            message: 'Password changed successfully'
        });
    } catch (error) {
        console.error('Change password error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to change password'
        });
    }
});

export default router;
