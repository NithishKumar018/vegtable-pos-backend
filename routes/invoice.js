import express from 'express';
import db from '../config/database.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// Generate invoice HTML for a sale - NO auth required so mobile browser can open it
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
            return res.status(404).send('<h1>Invoice not found</h1>');
        }

        const sale = sales[0];

        const [items] = await db.query(
            `SELECT si.*, p.name_english, p.name_tamil, p.short_form
             FROM sale_items si
             JOIN products p ON si.product_id = p.id
             WHERE si.sale_id = ?`,
            [req.params.id]
        );

        // Format date as dd/MM/yyyy
        const d = new Date(sale.date);
        const day = String(d.getDate()).padStart(2, '0');
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const year = d.getFullYear();
        const formattedDate = `${day}/${month}/${year}`;

        // Build item rows
        let itemRowsHTML = '';
        for (const item of items) {
            const productName = item.name_tamil || item.name_english;
            let kgDisplay = '';
            if (item.bags != 1 && item.kg_values) {
                kgDisplay = `<div class="text-muted">${item.kg_values}</div>`;
            }
            itemRowsHTML += `
                <tr>
                    <td>₹${item.rate}</td>
                    <td>${productName}${kgDisplay}</td>
                    <td>${item.bags}</td>
                    <td>${item.quantity}</td>
                    <td>₹${item.amount}</td>
                </tr>
            `;
        }

        // Build summary rows
        let summaryHTML = '';
        if (parseFloat(sale.subtotal) > 0) {
            summaryHTML += `
                <tr>
                    <td colspan="4" style="text-align: right">மொத்தம்</td>
                    <td>₹${parseFloat(sale.subtotal).toFixed(2)}</td>
                </tr>
            `;
        }
        if (parseFloat(sale.transport_charges) > 0) {
            summaryHTML += `
                <tr>
                    <td colspan="4" style="text-align: right">வாடகை</td>
                    <td>₹${parseFloat(sale.transport_charges).toFixed(2)}</td>
                </tr>
            `;
        }
        if (parseFloat(sale.wages) > 0) {
            summaryHTML += `
                <tr>
                    <td colspan="4" style="text-align: right">கூலி</td>
                    <td>₹${parseFloat(sale.wages).toFixed(2)}</td>
                </tr>
            `;
        }
        if (parseFloat(sale.old_pending) > 0) {
            summaryHTML += `
                <tr>
                    <td colspan="4" style="text-align: right">முன் பற்று</td>
                    <td>₹${parseFloat(sale.old_pending).toFixed(2)}</td>
                </tr>
            `;
        }
        if (parseFloat(sale.total_amount) > 0) {
            summaryHTML += `
                <tr class="grand-total-row">
                    <td colspan="4" style="text-align: right"><strong>மொத்த தொகை</strong></td>
                    <td><strong>₹${parseFloat(sale.total_amount).toFixed(2)}</strong></td>
                </tr>
            `;
        }

        // Complete standalone HTML page with inline CSS
        const html = `<!DOCTYPE html>
<html lang="ta">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Invoice #${sale.invoice_number} - ${sale.customer_name}</title>
    <script src="https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js"></script>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: "Times New Roman", serif;
            background: #f0f0f0;
            padding: 20px;
        }
        .invoice-actions {
            display: flex;
            justify-content: center;
            gap: 12px;
            margin-bottom: 20px;
            flex-wrap: wrap;
        }
        .invoice-actions button {
            padding: 10px 24px;
            border: none;
            border-radius: 8px;
            font-size: 14px;
            font-weight: 600;
            cursor: pointer;
            display: flex;
            align-items: center;
            gap: 8px;
        }
        .btn-print {
            background: #4a90d9;
            color: white;
        }
        .btn-download {
            background: #27ae60;
            color: white;
        }
        .btn-back {
            background: #666;
            color: white;
        }
        .invoice-container {
            font-family: "Times New Roman", serif;
            background: white;
            width: 800px;
            max-width: 100%;
            margin: 0 auto;
            padding: 20px;
            border: 1px solid #333;
            text-align: center;
        }
        .invoice-logo { margin-bottom: 10px; }
        .logo-image {
            max-width: 50px;
            height: auto;
            display: block;
            margin: 0 auto;
        }
        .invoice-header { text-align: center; margin-bottom: 15px; }
        .invoice-header h1 { margin: 0; font-size: 28px; font-weight: bold; }
        .invoice-header h5 { margin: 5px 0; font-size: 14px; font-weight: normal; }
        .invoice-divider { border: none; border-top: 1px solid #333; margin: 15px 0; }
        .invoice-meta {
            display: flex;
            justify-content: space-between;
            margin-bottom: 15px;
            font-size: 14px;
        }
        .invoice-customer { text-align: left; margin-bottom: 15px; }
        .invoice-customer p { margin: 0; font-size: 14px; }
        .invoice-table { width: 100%; border-collapse: collapse; margin-top: 15px; }
        .invoice-table th,
        .invoice-table td { border: 1px solid #333; padding: 8px; text-align: left; }
        .invoice-table th { background-color: #f5f5f5; font-weight: bold; }
        .invoice-table td { font-size: 14px; }
        .text-muted { color: #777; font-size: 60%; margin-top: 2px; }
        .grand-total-row td { font-weight: bold; font-size: 16px; }

        @media print {
            body { margin: 0; padding: 0; background: white; }
            .invoice-actions { display: none !important; }
            .invoice-container { border: 1px solid #333; box-shadow: none; page-break-after: avoid; }
        }
        @media (max-width: 850px) {
            .invoice-container { width: 100%; border: none; padding: 15px; }
            .invoice-table { font-size: 12px; }
            .invoice-table th, .invoice-table td { padding: 6px; }
        }
    </style>
</head>
<body>
    <div class="invoice-actions">
        <button class="btn-print" onclick="window.print()">🖨️ Print</button>
        <button class="btn-download" onclick="downloadInvoice()">📥 Download JPG</button>
    </div>

    <div id="invoice-content" class="invoice-container">
        <div class="invoice-logo">
            <img src="/uploads/jj_invoice.png" alt="JJ Traders Logo" class="logo-image" />
        </div>

        <div class="invoice-header">
            <h1>JJ TRADERS</h1>
            <h5>பாவூர்சத்திரம் - 627808</h5>
            <h5>செல்: 6382449294</h5>
        </div>

        <hr class="invoice-divider" />

        <div class="invoice-meta">
            <div>தேதி : ${formattedDate}</div>
            <div>Invoice No: ${sale.invoice_number}</div>
        </div>

        <div class="invoice-customer">
            <p>பெயர்: <strong>${sale.customer_name.toUpperCase()}</strong></p>
        </div>

        <table class="invoice-table">
            <thead>
                <tr>
                    <th>விலை</th>
                    <th>பொருள்</th>
                    <th>எண்ணம்</th>
                    <th>எடை</th>
                    <th>தொகை</th>
                </tr>
            </thead>
            <tbody>
                ${itemRowsHTML}
                ${summaryHTML}
            </tbody>
        </table>
    </div>

    <script>
        async function downloadInvoice() {
            try {
                const element = document.getElementById('invoice-content');
                const canvas = await html2canvas(element, {
                    scale: 2,
                    useCORS: true,
                    logging: false,
                    backgroundColor: '#ffffff'
                });
                canvas.toBlob((blob) => {
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = 'invoice-${sale.customer_name.toUpperCase()}-${sale.invoice_number}.jpg';
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                }, 'image/jpeg', 0.95);
            } catch (err) {
                alert('Failed to download. Please use Print instead.');
            }
        }
    </script>
</body>
</html>`;

        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(html);

    } catch (error) {
        console.error('Invoice generation error:', error);
        res.status(500).send('<h1>Failed to generate invoice</h1>');
    }
});

export default router;
