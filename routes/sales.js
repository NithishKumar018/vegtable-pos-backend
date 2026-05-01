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
            'SELECT invoice_number FROM sales ORDER BY id DESC LIMIT 1'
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

// Get all sales with filters
router.get('/', async (req, res) => {
    try {
        const { search, startDate, endDate, filter } = req.query;

        let query = `
            SELECT s.*, c.name as customer_name 
            FROM sales s
            JOIN customers c ON s.customer_id = c.id
            WHERE 1=1
        `;
        let params = [];

        // Apply date filters (MySQL syntax)
        if (filter === 'today') {
            query += ' AND DATE(s.date) = CURDATE()';
        } else if (filter === 'week') {
            query += ' AND YEARWEEK(s.date, 1) = YEARWEEK(CURDATE(), 1)';
        } else if (filter === 'month') {
            query += " AND DATE_FORMAT(s.date, '%Y-%m') = DATE_FORMAT(CURDATE(), '%Y-%m')";
        } else if (startDate && endDate) {
            query += ' AND s.date BETWEEN ? AND ?';
            params.push(startDate, endDate);
        }

        // Apply search
        if (search) {
            query += ' AND (s.invoice_number LIKE ? OR c.name LIKE ?)';
            const searchPattern = `%${search}%`;
            params.push(searchPattern, searchPattern);
        }

        query += ' ORDER BY s.date DESC, s.id DESC';

        const [sales] = await db.query(query, params);

        res.json({
            success: true,
            data: sales
        });
    } catch (error) {
        console.error('Get sales error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch sales'
        });
    }
});

// Get single sale with items
router.get('/:id', async (req, res) => {
    try {
        const [sales] = await db.query(
            `SELECT s.*, c.name as customer_name 
             FROM sales s
             JOIN customers c ON s.customer_id = c.id
             WHERE s.id = ?`,
            [req.params.id]
        );

        if (sales.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Sale not found'
            });
        }

        const [items] = await db.query(
            `SELECT si.*, p.name_english, p.name_tamil, p.short_form
             FROM sale_items si
             JOIN products p ON si.product_id = p.id
             WHERE si.sale_id = ?`,
            [req.params.id]
        );

        res.json({
            success: true,
            data: {
                ...sales[0],
                items
            }
        });
    } catch (error) {
        console.error('Get sale error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch sale'
        });
    }
});

// Create sale
router.post('/', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const {
            invoice_number,
            customer_id,
            date,
            items,
            subtotal,
            transport_charges,
            wages,
            old_pending,
            total_amount
        } = req.body;

        // Validation
        if (!invoice_number || !customer_id || !date || !items || items.length === 0) {
            throw new Error('Missing required fields');
        }

        // Insert sale
        const [saleResult] = await connection.query(
            `INSERT INTO sales 
             (invoice_number, customer_id, date, subtotal, transport_charges, wages, old_pending, total_amount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [invoice_number, customer_id, date, subtotal, transport_charges || 0, wages || 0, old_pending || 0, total_amount]
        );

        const saleId = saleResult.insertId;

        // Insert sale items
        for (const item of items) {
            await connection.query(
                `INSERT INTO sale_items 
                 (sale_id, product_id, rate, kg_values, bags, quantity, amount)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [saleId, item.product_id, item.rate, item.kg_values || null, item.bags || 0, item.quantity, item.amount]
            );
        }

        // Update customer pending amount
        await connection.query(
            'UPDATE customers SET pending_amount = ? WHERE id = ?',
            [total_amount, customer_id]
        );

        await connection.commit();

        res.status(201).json({
            success: true,
            message: 'Sale created successfully',
            data: { id: saleId }
        });
    } catch (error) {
        await connection.rollback();
        console.error('Create sale error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to create sale'
        });
    } finally {
        connection.release();
    }
});

// Update sale
router.put('/:id', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        const {
            invoice_number,
            customer_id,
            date,
            items,
            subtotal,
            transport_charges,
            wages,
            old_pending,
            total_amount
        } = req.body;

        // Get old sale data
        const [oldSale] = await connection.query(
            'SELECT customer_id, total_amount FROM sales WHERE id = ?',
            [req.params.id]
        );

        if (oldSale.length === 0) {
            throw new Error('Sale not found');
        }

        // If customer changed, revert old customer's pending amount
        if (oldSale[0].customer_id !== parseInt(customer_id)) {
            await connection.query(
                'UPDATE customers SET pending_amount = pending_amount - ? WHERE id = ?',
                [oldSale[0].total_amount, oldSale[0].customer_id]
            );
        }

        // Update sale
        await connection.query(
            `UPDATE sales 
             SET invoice_number = ?, customer_id = ?, date = ?, subtotal = ?, transport_charges = ?, 
                 wages = ?, old_pending = ?, total_amount = ?
             WHERE id = ?`,
            [invoice_number, customer_id, date, subtotal, transport_charges || 0, wages || 0, old_pending || 0, total_amount, req.params.id]
        );

        // Delete old items
        await connection.query('DELETE FROM sale_items WHERE sale_id = ?', [req.params.id]);

        // Insert new items
        for (const item of items) {
            await connection.query(
                `INSERT INTO sale_items 
                 (sale_id, product_id, rate, kg_values, bags, quantity, amount)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [req.params.id, item.product_id, item.rate, item.kg_values || null, item.bags || 0, item.quantity, item.amount]
            );
        }

        // Replace customer pending amount with new total
        await connection.query(
            'UPDATE customers SET pending_amount = ? WHERE id = ?',
            [total_amount, customer_id]
        );

        await connection.commit();

        res.json({
            success: true,
            message: 'Sale updated successfully'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Update sale error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to update sale'
        });
    } finally {
        connection.release();
    }
});

// Delete sale
router.delete('/:id', async (req, res) => {
    const connection = await db.getConnection();

    try {
        await connection.beginTransaction();

        // Get sale data
        const [sale] = await connection.query(
            'SELECT customer_id, total_amount FROM sales WHERE id = ?',
            [req.params.id]
        );

        if (sale.length === 0) {
            throw new Error('Sale not found');
        }

        // Revert pending amount
        await connection.query(
            'UPDATE customers SET pending_amount = pending_amount - ? WHERE id = ?',
            [sale[0].total_amount, sale[0].customer_id]
        );

        // Delete sale (items will be deleted by CASCADE)
        await connection.query('DELETE FROM sales WHERE id = ?', [req.params.id]);

        await connection.commit();

        res.json({
            success: true,
            message: 'Sale deleted successfully'
        });
    } catch (error) {
        await connection.rollback();
        console.error('Delete sale error:', error);
        res.status(500).json({
            success: false,
            message: error.message || 'Failed to delete sale'
        });
    } finally {
        connection.release();
    }
});

export default router;
