import express from 'express';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Get all customers
router.get('/', async (req, res) => {
    try {
        const { search } = req.query;

        let query = 'SELECT * FROM customers';
        let params = [];

        if (search) {
            query += ' WHERE name LIKE ?';
            params = [`%${search}%`];
        }

        query += ' ORDER BY name ASC';

        const [customers] = await db.query(query, params);

        res.json({
            success: true,
            data: customers
        });
    } catch (error) {
        console.error('Get customers error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch customers'
        });
    }
});

// Get single customer
router.get('/:id', async (req, res) => {
    try {
        const [customers] = await db.query(
            'SELECT * FROM customers WHERE id = ?',
            [req.params.id]
        );

        if (customers.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Customer not found'
            });
        }

        res.json({
            success: true,
            data: customers[0]
        });
    } catch (error) {
        console.error('Get customer error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch customer'
        });
    }
});

// Create customer
router.post('/', async (req, res) => {
    try {
        const { name } = req.body;

        if (!name) {
            return res.status(400).json({
                success: false,
                message: 'Customer name is required'
            });
        }

        const [result] = await db.query(
            'INSERT INTO customers (name, pending_amount) VALUES (?, 0.00)',
            [name.toUpperCase()]
        );

        res.status(201).json({
            success: true,
            message: 'Customer created successfully',
            data: {
                id: result.insertId,
                name: name.toUpperCase(),
                pending_amount: 0.00
            }
        });
    } catch (error) {
        console.error('Create customer error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create customer'
        });
    }
});

// Update customer
router.put('/:id', async (req, res) => {
    try {
        const { name, pending_amount } = req.body;

        if (!name) {
            return res.status(400).json({
                success: false,
                message: 'Customer name is required'
            });
        }

        // Build update query dynamically based on provided fields
        let updateFields = ['name = ?'];
        let params = [name.toUpperCase()];

        if (pending_amount !== undefined && pending_amount !== null) {
            updateFields.push('pending_amount = ?');
            params.push(parseFloat(pending_amount));
        }

        params.push(req.params.id);

        const [result] = await db.query(
            `UPDATE customers SET ${updateFields.join(', ')} WHERE id = ?`,
            params
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Customer not found'
            });
        }

        res.json({
            success: true,
            message: 'Customer updated successfully'
        });
    } catch (error) {
        console.error('Update customer error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update customer'
        });
    }
});

// Delete customer
router.delete('/:id', async (req, res) => {
    try {
        // Check if customer has sales or payments
        const [sales] = await db.query(
            'SELECT COUNT(*) as count FROM sales WHERE customer_id = ?',
            [req.params.id]
        );

        const [payments] = await db.query(
            'SELECT COUNT(*) as count FROM payments WHERE customer_id = ?',
            [req.params.id]
        );

        if (sales[0].count > 0 || payments[0].count > 0) {
            return res.status(400).json({
                success: false,
                message: 'Cannot delete customer. Customer has sales or payment records.'
            });
        }

        const [result] = await db.query(
            'DELETE FROM customers WHERE id = ?',
            [req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Customer not found'
            });
        }

        res.json({
            success: true,
            message: 'Customer deleted successfully'
        });
    } catch (error) {
        console.error('Delete customer error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete customer'
        });
    }
});

export default router;
