import express from 'express';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Get dashboard stats
router.get('/stats', async (req, res) => {
    try {
        // Today sales
        const [todaySales] = await db.query(
            'SELECT COALESCE(SUM(total_amount), 0) as total FROM sales WHERE DATE(date) = CURDATE()'
        );

        // This month sales
        const [monthSales] = await db.query(
            `SELECT COALESCE(SUM(total_amount), 0) as total FROM sales 
             WHERE DATE_FORMAT(date, '%Y-%m') = DATE_FORMAT(CURDATE(), '%Y-%m')`
        );

        // Total pending amount
        const [pendingTotal] = await db.query(
            'SELECT COALESCE(SUM(pending_amount), 0) as total FROM customers'
        );

        // Total customers
        const [customerCount] = await db.query(
            'SELECT COUNT(*) as count FROM customers'
        );

        // Total products
        const [productCount] = await db.query(
            'SELECT COUNT(*) as count FROM products'
        );

        res.json({
            success: true,
            data: {
                todaySales: parseFloat(todaySales[0].total),
                monthSales: parseFloat(monthSales[0].total),
                pendingTotal: parseFloat(pendingTotal[0].total),
                customerCount: customerCount[0].count,
                productCount: productCount[0].count
            }
        });
    } catch (error) {
        console.error('Get stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch dashboard stats'
        });
    }
});

// Get sales trend (last 30 days)
router.get('/sales-trend', async (req, res) => {
    try {
        const [trend] = await db.query(
            `SELECT DATE(date) as date, COALESCE(SUM(total_amount), 0) as total
             FROM sales
             WHERE date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
             GROUP BY DATE(date)
             ORDER BY date ASC`
        );

        res.json({
            success: true,
            data: trend
        });
    } catch (error) {
        console.error('Get sales trend error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch sales trend'
        });
    }
});

// Get product distribution
router.get('/product-distribution', async (req, res) => {
    try {
        const [distribution] = await db.query(
            `SELECT p.name_english as product, COALESCE(SUM(si.amount), 0) as total
             FROM products p
             LEFT JOIN sale_items si ON p.id = si.product_id
             GROUP BY p.id, p.name_english
             ORDER BY total DESC
             LIMIT 10`
        );

        res.json({
            success: true,
            data: distribution
        });
    } catch (error) {
        console.error('Get product distribution error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch product distribution'
        });
    }
});

// Get monthly profit/loss
router.get('/profit-loss', async (req, res) => {
    try {
        const [data] = await db.query(
            `SELECT 
                DATE_FORMAT(date, '%Y-%m') as month,
                'Sales' as type,
                COALESCE(SUM(total_amount), 0) as amount
             FROM sales
             WHERE date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
             GROUP BY DATE_FORMAT(date, '%Y-%m')
             
             UNION ALL
             
             SELECT 
                DATE_FORMAT(date, '%Y-%m') as month,
                'Purchases' as type,
                COALESCE(SUM(total_amount), 0) as amount
             FROM purchases
             WHERE date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
             GROUP BY DATE_FORMAT(date, '%Y-%m')
             
             UNION ALL
             
             SELECT 
                DATE_FORMAT(date, '%Y-%m') as month,
                'Expenses' as type,
                COALESCE(SUM(amount), 0) as amount
             FROM expenses
             WHERE date >= DATE_SUB(CURDATE(), INTERVAL 12 MONTH)
             GROUP BY DATE_FORMAT(date, '%Y-%m')
             
             ORDER BY month ASC, type ASC`
        );

        res.json({
            success: true,
            data: data
        });
    } catch (error) {
        console.error('Get profit/loss error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch profit/loss data'
        });
    }
});

// Get enhanced stats for dashboard
router.get('/enhanced-stats', async (req, res) => {
    try {
        // Today sales (subtotal)
        const [todaySales] = await db.query(
            'SELECT COALESCE(SUM(subtotal), 0) as total FROM sales WHERE DATE(date) = CURDATE()'
        );

        // Total sales (subtotal)
        const [totalSales] = await db.query(
            'SELECT COALESCE(SUM(subtotal), 0) as total FROM sales'
        );

        // Today purchases
        const [todayPurchases] = await db.query(
            'SELECT COALESCE(SUM(total_amount), 0) as total FROM purchases WHERE DATE(date) = CURDATE()'
        );

        // Total purchases
        const [totalPurchases] = await db.query(
            'SELECT COALESCE(SUM(total_amount), 0) as total FROM purchases'
        );

        // Today Profit Calculation
        const [profitResult] = await db.query(
            `SELECT COALESCE(SUM(si.amount - (si.quantity * COALESCE((
                SELECT rate FROM purchase_items pi 
                WHERE pi.product_id = si.product_id 
                ORDER BY pi.id DESC LIMIT 1
             ), 0))), 0) as profit
             FROM sale_items si
             JOIN sales s ON si.sale_id = s.id
             WHERE DATE(s.date) = CURDATE()`
        );
        const todayProfit = parseFloat(profitResult[0].profit);

        // Top product by quantity
        const [topProduct] = await db.query(
            `SELECT p.name_english, COALESCE(SUM(si.quantity), 0) as qty
             FROM products p
             LEFT JOIN sale_items si ON p.id = si.product_id
             GROUP BY p.id, p.name_english
             ORDER BY qty DESC
             LIMIT 1`
        );

        // Customer and product counts
        const [customerCount] = await db.query('SELECT COUNT(*) as count FROM customers');
        const [productCount] = await db.query('SELECT COUNT(*) as count FROM products');

        res.json({
            success: true,
            data: {
                todaySales: parseFloat(todaySales[0].total),
                totalSales: parseFloat(totalSales[0].total),
                todayPurchases: parseFloat(todayPurchases[0].total),
                totalPurchases: parseFloat(totalPurchases[0].total),
                todayProfit: todayProfit,
                topProduct: {
                    name: topProduct.length > 0 ? topProduct[0].name_english : 'N/A',
                    quantity: topProduct.length > 0 ? parseFloat(topProduct[0].qty) : 0
                },
                customerCount: customerCount[0].count,
                productCount: productCount[0].count
            }
        });
    } catch (error) {
        console.error('Get enhanced stats error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch enhanced stats',
            error: error.message
        });
    }
});

// Get last 7 days sales
router.get('/last-7-days', async (req, res) => {
    try {
        const [data] = await db.query(
            `SELECT DATE(date) as date, COALESCE(SUM(subtotal), 0) as amount
             FROM sales
             WHERE date >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
             GROUP BY DATE(date)
             ORDER BY date ASC`
        );

        res.json({
            success: true,
            data: data
        });
    } catch (error) {
        console.error('Get last 7 days error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch last 7 days data',
            error: error.message
        });
    }
});

// Get top 5 customers by sales
router.get('/top-customers', async (req, res) => {
    try {
        const [data] = await db.query(
            `SELECT c.name as customer_name, COALESCE(SUM(s.subtotal), 0) as total
             FROM customers c
             LEFT JOIN sales s ON c.id = s.customer_id
             GROUP BY c.id, c.name
             HAVING total > 0
             ORDER BY total DESC
             LIMIT 5`
        );

        res.json({
            success: true,
            data: data
        });
    } catch (error) {
        console.error('Get top customers error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch top customers',
            error: error.message
        });
    }
});

// Get all products sorted by quantity
router.get('/products-by-quantity', async (req, res) => {
    try {
        const [data] = await db.query(
            `SELECT p.name_english as product_name, p.name_tamil, COALESCE(SUM(si.quantity), 0) as quantity
             FROM products p
             LEFT JOIN sale_items si ON p.id = si.product_id
             GROUP BY p.id, p.name_english, p.name_tamil
             ORDER BY quantity DESC`
        );

        res.json({
            success: true,
            data: data
        });
    } catch (error) {
        console.error('Get products by quantity error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch products by quantity',
            error: error.message
        });
    }
});

// Get recent entries (last 7 days sales and purchases)
router.get('/recent-entries', async (req, res) => {
    try {
        const [data] = await db.query(
            `SELECT date as entry_date, subtotal, total_amount, 'Sales' as type
             FROM sales
             WHERE date >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
             UNION ALL
             SELECT date as entry_date, 0 as subtotal, total_amount, 'Purchase' as type
             FROM purchases
             WHERE date >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
             ORDER BY entry_date DESC`
        );

        res.json({
            success: true,
            data: data
        });
    } catch (error) {
        console.error('Get recent entries error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch recent entries',
            error: error.message
        });
    }
});

export default router;
