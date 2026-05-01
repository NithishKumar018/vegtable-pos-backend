import express from 'express';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Get all payments
router.get('/', async (req, res) => {
    try {
        const { search } = req.query;

        let query = `
            SELECT p.*, c.name as customer_name, c.pending_amount as current_pending
            FROM payments p
            JOIN customers c ON p.customer_id = c.id
            WHERE 1=1
        `;
        let params = [];

        if (search) {
            query += ' AND c.name LIKE ?';
            params = [`%${search}%`];
        }

        query += ' ORDER BY p.date DESC, p.id DESC';

        const [payments] = await db.query(query, params);

        res.json({
            success: true,
            data: payments
        });
    } catch (error) {
        console.error('Get payments error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch payments'
        });
    }
});

// Get single payment
router.get('/:id', async (req, res) => {
    try {
        const [payments] = await db.query(
            `SELECT p.*, c.name as customer_name
             FROM payments p
             JOIN customers c ON p.customer_id = c.id
             WHERE p.id = ?`,
            [req.params.id]
        );

        if (payments.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Payment not found'
            });
        }

        res.json({
            success: true,
            data: payments[0]
        });
    } catch (error) {
        console.error('Get payment error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch payment'
        });
    }
});

// Create payment
router.post('/', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const { customer_id, date, paid_amount, discount } = req.body;

        if (!customer_id || !date || !paid_amount) {
            throw new Error('Missing required fields');
        }

        // Get current pending
        const [customer] = await connection.query(
            'SELECT pending_amount FROM customers WHERE id = ?',
            [customer_id]
        );

        if (customer.length === 0) {
            throw new Error('Customer not found');
        }

        const oldPending = parseFloat(customer[0].pending_amount);
        const paidAmt = parseFloat(paid_amount);
        const discountAmt = parseFloat(discount) || 0;
        const newPending = oldPending - paidAmt - discountAmt;

        // Insert payment
        const [result] = await connection.query(
            `INSERT INTO payments 
             (customer_id, date, paid_amount, discount, old_pending, new_pending)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [customer_id, date, paidAmt, discountAmt, oldPending, newPending]
        );

        // Update customer pending
        await connection.query(
            'UPDATE customers SET pending_amount = ? WHERE id = ?',
            [newPending, customer_id]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Payment recorded successfully',
            data: { id: result.insertId }
        });
    } catch (error) {
        await connection.rollback();
        console.error('Create payment error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to record payment'
        });
    } finally {
        connection.release();
    }
});

// Update payment
router.put('/:id', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const { customer_id, date, paid_amount, discount } = req.body;

        // Get old payment data
        const [oldPayment] = await connection.query(
            'SELECT customer_id, paid_amount, discount, old_pending FROM payments WHERE id = ?',
            [req.params.id]
        );

        if (oldPayment.length === 0) {
            throw new Error('Payment not found');
        }

        // Revert old payment effect
        const oldPaidTotal = parseFloat(oldPayment[0].paid_amount) + parseFloat(oldPayment[0].discount);
        await connection.query(
            'UPDATE customers SET pending_amount = pending_amount + ? WHERE id = ?',
            [oldPaidTotal, oldPayment[0].customer_id]
        );

        // Get current pending (after revert)
        const [customer] = await connection.query(
            'SELECT pending_amount FROM customers WHERE id = ?',
            [customer_id]
        );

        const currentPending = parseFloat(customer[0].pending_amount);
        const paidAmt = parseFloat(paid_amount);
        const discountAmt = parseFloat(discount) || 0;
        const newPending = currentPending - paidAmt - discountAmt;

        // Update payment
        await connection.query(
            `UPDATE payments 
             SET customer_id = ?, date = ?, paid_amount = ?, discount = ?, 
                 old_pending = ?, new_pending = ?
             WHERE id = ?`,
            [customer_id, date, paidAmt, discountAmt, currentPending, newPending, req.params.id]
        );

        // Apply new payment effect
        await connection.query(
            'UPDATE customers SET pending_amount = ? WHERE id = ?',
            [newPending, customer_id]
        );

        await connection.commit();

        res.json({
            success: true,
            message: 'Payment updated successfully'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Update payment error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to update payment'
        });
    } finally {
        connection.release();
    }
});

// Delete payment
router.delete('/:id', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // Get payment data
        const [payment] = await connection.query(
            'SELECT customer_id, paid_amount, discount FROM payments WHERE id = ?',
            [req.params.id]
        );

        if (payment.length === 0) {
            throw new Error('Payment not found');
        }

        // Revert pending amount
        const paidTotal = parseFloat(payment[0].paid_amount) + parseFloat(payment[0].discount);
        await connection.query(
            'UPDATE customers SET pending_amount = pending_amount + ? WHERE id = ?',
            [paidTotal, payment[0].customer_id]
        );

        // Delete payment
        await connection.query('DELETE FROM payments WHERE id = ?', [req.params.id]);

        await connection.commit();

        res.json({
            success: true,
            message: 'Payment deleted successfully'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Delete payment error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to delete payment'
        });
    } finally {
        connection.release();
    }
});

export default router;
