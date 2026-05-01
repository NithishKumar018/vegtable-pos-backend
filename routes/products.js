import express from 'express';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Get all products
router.get('/', async (req, res) => {
    try {
        const { search } = req.query;

        let query = 'SELECT * FROM products';
        let params = [];

        if (search) {
            query += ' WHERE name_english LIKE ? OR name_tamil LIKE ? OR short_form LIKE ?';
            const searchPattern = `%${search}%`;
            params = [searchPattern, searchPattern, searchPattern];
        }

        query += ' ORDER BY name_english ASC';

        const [products] = await db.query(query, params);

        res.json({
            success: true,
            data: products
        });
    } catch (error) {
        console.error('Get products error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch products'
        });
    }
});

// Get single product
router.get('/:id', async (req, res) => {
    try {
        const [products] = await db.query(
            'SELECT * FROM products WHERE id = ?',
            [req.params.id]
        );

        if (products.length === 0) {
            return res.status(404).json({
                success: false,
                message: 'Product not found'
            });
        }

        res.json({
            success: true,
            data: products[0]
        });
    } catch (error) {
        console.error('Get product error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch product'
        });
    }
});

// Create product
router.post('/', async (req, res) => {
    try {
        const { name_english, name_tamil, short_form } = req.body;

        if (!name_english || !short_form) {
            return res.status(400).json({
                success: false,
                message: 'Product name (English) and short form are required'
            });
        }

        const [result] = await db.query(
            'INSERT INTO products (name_english, name_tamil, short_form) VALUES (?, ?, ?)',
            [name_english, name_tamil || '', short_form.toUpperCase()]
        );

        res.status(201).json({
            success: true,
            message: 'Product created successfully',
            data: {
                id: result.insertId,
                name_english,
                name_tamil,
                short_form: short_form.toUpperCase()
            }
        });
    } catch (error) {
        console.error('Create product error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to create product'
        });
    }
});

// Update product
router.put('/:id', async (req, res) => {
    try {
        const { name_english, name_tamil, short_form } = req.body;

        if (!name_english || !short_form) {
            return res.status(400).json({
                success: false,
                message: 'Product name (English) and short form are required'
            });
        }

        const [result] = await db.query(
            'UPDATE products SET name_english = ?, name_tamil = ?, short_form = ? WHERE id = ?',
            [name_english, name_tamil || '', short_form.toUpperCase(), req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Product not found'
            });
        }

        res.json({
            success: true,
            message: 'Product updated successfully'
        });
    } catch (error) {
        console.error('Update product error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to update product'
        });
    }
});

// Delete product
router.delete('/:id', async (req, res) => {
    try {
        // Check if product is used in sales or purchases
        const [saleItems] = await db.query(
            'SELECT COUNT(*) as count FROM sale_items WHERE product_id = ?',
            [req.params.id]
        );

        const [purchaseItems] = await db.query(
            'SELECT COUNT(*) as count FROM purchase_items WHERE product_id = ?',
            [req.params.id]
        );

        if (saleItems[0].count > 0 || purchaseItems[0].count > 0) {
            return res.status(400).json({
                success: false,
                message: 'Cannot delete product. It is used in sales or purchases.'
            });
        }

        const [result] = await db.query(
            'DELETE FROM products WHERE id = ?',
            [req.params.id]
        );

        if (result.affectedRows === 0) {
            return res.status(404).json({
                success: false,
                message: 'Product not found'
            });
        }

        res.json({
            success: true,
            message: 'Product deleted successfully'
        });
    } catch (error) {
        console.error('Delete product error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to delete product'
        });
    }
});

export default router;
