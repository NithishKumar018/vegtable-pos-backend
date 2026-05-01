import express from 'express';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// All routes require authentication
router.use(authMiddleware);

// Today sales report (subtotal only)
router.get('/today-sales', async (req, res) => {
    try {
        const [sales] = await db.query(
            `SELECT s.*, c.name as customer_name
             FROM sales s
             JOIN customers c ON s.customer_id = c.id
             WHERE DATE(s.date) = CURDATE()
             ORDER BY s.id DESC`
        );

        const totalSubtotal = sales.reduce((sum, sale) => sum + parseFloat(sale.subtotal), 0);

        res.json({
            success: true,
            data: {
                sales,
                totalSubtotal
            }
        });
    } catch (error) {
        console.error('Get today sales report error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch today sales report'
        });
    }
});

// Profit & Loss report with date-wise breakdown
router.get('/profit-loss', async (req, res) => {
    try {
        const { startDate, endDate, month } = req.query;

        let dateCondition = '';
        let params = [];

        if (month) {
            // Format: YYYY-MM
            dateCondition = "WHERE DATE_FORMAT(date, '%Y-%m') = ?";
            params = [month];
        } else if (startDate && endDate) {
            dateCondition = 'WHERE date BETWEEN ? AND ?';
            params = [startDate, endDate];
        } else {
            // Default to current month
            dateCondition = "WHERE DATE_FORMAT(date, '%Y-%m') = DATE_FORMAT(CURDATE(), '%Y-%m')";
        }

        // Get date-wise sales (using subtotal)
        const [salesByDate] = await db.query(
            `SELECT DATE(date) as date, COALESCE(SUM(subtotal), 0) as total 
             FROM sales ${dateCondition}
             GROUP BY DATE(date)
             ORDER BY DATE(date)`,
            params
        );

        // Get date-wise purchases (using subtotal)
        const [purchasesByDate] = await db.query(
            `SELECT DATE(date) as date, COALESCE(SUM(subtotal), 0) as total 
             FROM purchases ${dateCondition}
             GROUP BY DATE(date)
             ORDER BY DATE(date)`,
            params
        );

        // Get total expenses
        const [expensesData] = await db.query(
            `SELECT COALESCE(SUM(amount), 0) as total FROM expenses ${dateCondition}`,
            params
        );

        // Merge data by date
        const dateMap = {};

        salesByDate.forEach(row => {
            const dateStr = row.date instanceof Date
                ? row.date.toISOString().split('T')[0]
                : String(row.date);
            if (!dateMap[dateStr]) dateMap[dateStr] = { date: dateStr, sales: 0, purchases: 0 };
            dateMap[dateStr].sales = parseFloat(row.total);
        });

        purchasesByDate.forEach(row => {
            const dateStr = row.date instanceof Date
                ? row.date.toISOString().split('T')[0]
                : String(row.date);
            if (!dateMap[dateStr]) dateMap[dateStr] = { date: dateStr, sales: 0, purchases: 0 };
            dateMap[dateStr].purchases = parseFloat(row.total);
        });

        // Calculate profit for each date
        const dailyData = Object.values(dateMap).map(item => ({
            date: item.date,
            sales: item.sales,
            purchases: item.purchases,
            profit: item.sales - item.purchases
        })).sort((a, b) => new Date(a.date) - new Date(b.date));

        // Calculate totals
        const totalSales = dailyData.reduce((sum, item) => sum + item.sales, 0);
        const totalPurchases = dailyData.reduce((sum, item) => sum + item.purchases, 0);
        const totalExpenses = parseFloat(expensesData[0].total);
        const profitLoss = totalSales - totalPurchases - totalExpenses;

        res.json({
            success: true,
            data: {
                dailyData,
                totalSales,
                totalPurchases,
                totalExpenses,
                profitLoss,
                isProfitable: profitLoss >= 0,
                period: { startDate, endDate, month }
            }
        });
    } catch (error) {
        console.error('Get profit/loss report error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch profit/loss report'
        });
    }
});


// Product Performance Report (Sales vs Purchases)
router.get('/product-performance', async (req, res) => {
    try {
        const { startDate, endDate } = req.query;

        // Default to last 30 days if not provided
        let start = startDate;
        let end = endDate;

        if (!startDate || !endDate) {
            const today = new Date();
            const thirtyDaysAgo = new Date(today);
            thirtyDaysAgo.setDate(today.getDate() - 30);

            end = today.toISOString().split('T')[0];
            start = thirtyDaysAgo.toISOString().split('T')[0];
        }

        // Get Sales Data
        const [salesData] = await db.query(
            `SELECT 
                p.name_english as product_name, 
                SUM(si.quantity) as qty, 
                SUM(si.amount) as amt
             FROM sale_items si
             JOIN sales s ON si.sale_id = s.id
             JOIN products p ON si.product_id = p.id
             WHERE DATE(s.date) BETWEEN ? AND ?
             GROUP BY p.name_english`,
            [start, end]
        );

        // Get Purchase Data
        const [purchaseData] = await db.query(
            `SELECT 
                p.name_english as product_name, 
                SUM(pi.quantity) as qty, 
                SUM(pi.amount) as amt
             FROM purchase_items pi
             JOIN purchases pu ON pi.purchase_id = pu.id
             JOIN products p ON pi.product_id = p.id
             WHERE DATE(pu.date) BETWEEN ? AND ?
             GROUP BY p.name_english`,
            [start, end]
        );

        // Merge Data
        const products = {};

        // Process Sales
        salesData.forEach(row => {
            const name = row.product_name;
            if (!products[name]) products[name] = { name };
            products[name].sales_qty = parseFloat(row.qty) || 0;
            products[name].sales_amt = parseFloat(row.amt) || 0;
        });

        // Process Purchases
        purchaseData.forEach(row => {
            const name = row.product_name;
            if (!products[name]) products[name] = { name };
            products[name].purchase_qty = parseFloat(row.qty) || 0;
            products[name].purchase_amt = parseFloat(row.amt) || 0;
        });

        // Calculate Profit/Loss and Format
        const reportData = Object.values(products).map(p => {
            const salesAmt = p.sales_amt || 0;
            const purchaseAmt = p.purchase_amt || 0;
            return {
                product_name: p.name,
                purchase_qty: p.purchase_qty || 0,
                purchase_amt: purchaseAmt,
                sales_qty: p.sales_qty || 0,
                sales_amt: salesAmt,
                profit: salesAmt - purchaseAmt
            };
        });

        res.json({
            success: true,
            data: reportData,
            period: { start, end }
        });

    } catch (error) {
        console.error('Get product performance report error:', error);
        res.status(500).json({
            success: false,
            message: 'Failed to fetch product performance report'
        });
    }
});

export default router;
