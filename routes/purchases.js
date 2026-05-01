import express from 'express';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Get next invoice number
router.get('/next-invoice', async (req, res) => {
    try {
        const [result] = await db.query(
            'SELECT invoice_number FROM purchases ORDER BY id DESC LIMIT 1'
        );

        let nextInvoice = '0001';
        if (result.length > 0) {
            const lastInvoice = result[0].invoice_number;
            const lastNumber = parseInt(lastInvoice);
            nextInvoice = String(lastNumber + 1).padStart(4, '0');
        }

        res.json({
            success: true,
            data: nextInvoice
        });
    } catch (error) {
        console.error('Get next invoice error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to get next invoice number'
        });
    }
});

// Get all purchases with filters
router.get('/', async (req, res) => {
    try {
        const { search, startDate, endDate, filter } = req.query;

        let query = 'SELECT * FROM purchases WHERE 1=1';
        let params = [];

        // Apply date filters (MySQL syntax)
        if (filter === 'today') {
            query += ' AND DATE(date) = CURDATE()';
        } else if (filter === 'week') {
            query += ' AND YEARWEEK(date, 1) = YEARWEEK(CURDATE(), 1)';
        } else if (filter === 'month') {
            query += ' AND DATE_FORMAT(date, \'%Y-%m\') = DATE_FORMAT(CURDATE(), \'%Y-%m\')';
        } else if (startDate && endDate) {
            query += ' AND date BETWEEN ? AND ?';
            params.push(startDate, endDate);
        }

        // Apply search
        if (search) {
            query += ' AND (invoice_number LIKE ? OR supplier_name LIKE ?)';
            const searchPattern = `%${search}%`;
            params.push(searchPattern, searchPattern);
        }

        query += ' ORDER BY date DESC, id DESC';

        const [purchases] = await db.query(query, params);

        res.json({
            success: true,
            data: purchases
        });
    } catch (error) {
        console.error('Get purchases error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch purchases'
        });
    }
});

// Get single purchase with items
router.get('/:id', async (req, res) => {
    try {
        const [purchases] = await db.query(
            'SELECT * FROM purchases WHERE id = ?',
            [req.params.id]
        );

        if (purchases.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Purchase not found'
            });
        }

        const [items] = await db.query(
            `SELECT pi.*, p.name_english, p.name_tamil, p.short_form
             FROM purchase_items pi
             JOIN products p ON pi.product_id = p.id
             WHERE pi.purchase_id = ?`,
            [req.params.id]
        );

        res.json({
            success: true,
            data: {
                ...purchases[0],
                items
            }
        });
    } catch (error) {
        console.error('Get purchase error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch purchase'
        });
    }
});

// Create purchase
router.post('/', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const {
            invoice_number,
            supplier_name,
            date,
            items,
            subtotal,
            transport_charges,
            wages,
            total_amount
        } = req.body;

        // Validation
        if (!invoice_number || !supplier_name || !date || !items || items.length === 0) {
            throw new Error('Missing required fields');
        }

        // Insert purchase
        const [purchaseResult] = await connection.query(
            `INSERT INTO purchases 
             (invoice_number, supplier_name, date, subtotal, transport_charges, wages, total_amount)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [invoice_number, supplier_name.toUpperCase(), date, subtotal, transport_charges || 0, wages || 0, total_amount]
        );

        const purchaseId = purchaseResult.insertId;

        // Insert purchase items
        for (const item of items) {
            await connection.query(
                `INSERT INTO purchase_items 
                 (purchase_id, product_id, rate, kg_values, bags, quantity, amount)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [purchaseId, item.product_id, item.rate, item.kg_values || null, item.bags || 0, item.quantity, item.amount]
            );
        }

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Purchase created successfully',
            data: { id: purchaseId }
        });
    } catch (error) {
        await connection.rollback();
        console.error('Create purchase error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to create purchase'
        });
    } finally {
        connection.release();
    }
});

// Update purchase
router.put('/:id', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const {
            supplier_name,
            date,
            items,
            subtotal,
            transport_charges,
            wages,
            total_amount
        } = req.body;

        // Update purchase
        const [result] = await connection.query(
            `UPDATE purchases 
             SET supplier_name = ?, date = ?, subtotal = ?, transport_charges = ?, 
                 wages = ?, total_amount = ?
             WHERE id = ?`,
            [supplier_name.toUpperCase(), date, subtotal, transport_charges || 0, wages || 0, total_amount, req.params.id]
        );

        if (result.affectedRows === 0) {
            throw new Error('Purchase not found');
        }

        // Delete old items
        await connection.query('DELETE FROM purchase_items WHERE purchase_id = ?', [req.params.id]);

        // Insert new items
        for (const item of items) {
            await connection.query(
                `INSERT INTO purchase_items 
                 (purchase_id, product_id, rate, kg_values, bags, quantity, amount)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [req.params.id, item.product_id, item.rate, item.kg_values || null, item.bags || 0, item.quantity, item.amount]
            );
        }

        await connection.commit();

        res.json({
            success: true,
            message: 'Purchase updated successfully'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Update purchase error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to update purchase'
        });
    } finally {
        connection.release();
    }
});

// Delete purchase
router.delete('/:id', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // Delete purchase (items will be deleted by CASCADE)
        const [result] = await connection.query('DELETE FROM purchases WHERE id = ?', [req.params.id]);

        if (result.affectedRows === 0) {
            throw new Error('Purchase not found');
        }

        await connection.commit();

        res.json({
            success: true,
            message: 'Purchase deleted successfully'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Delete purchase error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to delete purchase'
        });
    } finally {
        connection.release();
    }
});

export default router;
