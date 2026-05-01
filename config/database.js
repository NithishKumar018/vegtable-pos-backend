import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
dotenv.config();

// ─── Connection Pool ────────────────────────────────────────────────────────
const pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    charset: 'utf8mb4',
});

// ─── Table Creation (CREATE IF NOT EXISTS – safe for existing DBs) ──────────
async function createTables() {
    const conn = await pool.getConnection();
    try {
        // Users
        await conn.query(`CREATE TABLE IF NOT EXISTS users (
            id            INT           PRIMARY KEY AUTO_INCREMENT,
            username      VARCHAR(50)   UNIQUE NOT NULL,
            password_hash VARCHAR(255)  NOT NULL,
            full_name     VARCHAR(100)  NOT NULL,
            profile_image VARCHAR(255)  DEFAULT NULL,
            created_at    TIMESTAMP     DEFAULT CURRENT_TIMESTAMP
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Customers
        await conn.query(`CREATE TABLE IF NOT EXISTS customers (
            id             INT            PRIMARY KEY AUTO_INCREMENT,
            name           VARCHAR(100)   NOT NULL,
            pending_amount DECIMAL(10,2)  DEFAULT 0.00,
            created_at     TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
            updated_at     TIMESTAMP      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_customers_name (name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Products
        await conn.query(`CREATE TABLE IF NOT EXISTS products (
            id            INT          PRIMARY KEY AUTO_INCREMENT,
            name_english  VARCHAR(100) NOT NULL,
            name_tamil    VARCHAR(100),
            short_form    VARCHAR(20)  NOT NULL,
            created_at    TIMESTAMP    DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_products_short_form (short_form)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Sales
        await conn.query(`CREATE TABLE IF NOT EXISTS sales (
            id                INT            PRIMARY KEY AUTO_INCREMENT,
            invoice_number    VARCHAR(20)    UNIQUE NOT NULL,
            customer_id       INT            NOT NULL,
            date              DATE           NOT NULL,
            subtotal          DECIMAL(10,2)  NOT NULL DEFAULT 0.00,
            transport_charges DECIMAL(10,2)  DEFAULT 0.00,
            wages             DECIMAL(10,2)  DEFAULT 0.00,
            old_pending       DECIMAL(10,2)  DEFAULT 0.00,
            total_amount      DECIMAL(10,2)  NOT NULL,
            created_at        TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
            updated_at        TIMESTAMP      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
            INDEX idx_sales_date     (date),
            INDEX idx_sales_invoice  (invoice_number),
            INDEX idx_sales_customer (customer_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Sale Items
        await conn.query(`CREATE TABLE IF NOT EXISTS sale_items (
            id         INT            PRIMARY KEY AUTO_INCREMENT,
            sale_id    INT            NOT NULL,
            product_id INT            NOT NULL,
            rate       DECIMAL(10,2)  NOT NULL,
            kg_values  TEXT,
            bags       INT            DEFAULT 0,
            quantity   DECIMAL(10,2)  NOT NULL,
            amount     DECIMAL(10,2)  NOT NULL,
            FOREIGN KEY (sale_id)    REFERENCES sales(id)    ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
            INDEX idx_sale_items_sale    (sale_id),
            INDEX idx_sale_items_product (product_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Purchases
        await conn.query(`CREATE TABLE IF NOT EXISTS purchases (
            id                INT            PRIMARY KEY AUTO_INCREMENT,
            invoice_number    VARCHAR(20)    UNIQUE NOT NULL,
            supplier_name     VARCHAR(100)   NOT NULL,
            date              DATE           NOT NULL,
            subtotal          DECIMAL(10,2)  NOT NULL DEFAULT 0.00,
            transport_charges DECIMAL(10,2)  DEFAULT 0.00,
            wages             DECIMAL(10,2)  DEFAULT 0.00,
            total_amount      DECIMAL(10,2)  NOT NULL,
            created_at        TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
            updated_at        TIMESTAMP      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            INDEX idx_purchases_date     (date),
            INDEX idx_purchases_invoice  (invoice_number),
            INDEX idx_purchases_supplier (supplier_name)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Purchase Items
        await conn.query(`CREATE TABLE IF NOT EXISTS purchase_items (
            id          INT            PRIMARY KEY AUTO_INCREMENT,
            purchase_id INT            NOT NULL,
            product_id  INT            NOT NULL,
            rate        DECIMAL(10,2)  NOT NULL,
            kg_values   TEXT,
            bags        INT            DEFAULT 0,
            quantity    DECIMAL(10,2)  NOT NULL,
            amount      DECIMAL(10,2)  NOT NULL,
            FOREIGN KEY (purchase_id) REFERENCES purchases(id) ON DELETE CASCADE,
            FOREIGN KEY (product_id)  REFERENCES products(id)  ON DELETE RESTRICT,
            INDEX idx_purchase_items_purchase (purchase_id),
            INDEX idx_purchase_items_product  (product_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Payments
        await conn.query(`CREATE TABLE IF NOT EXISTS payments (
            id          INT            PRIMARY KEY AUTO_INCREMENT,
            customer_id INT            NOT NULL,
            date        DATE           NOT NULL,
            paid_amount DECIMAL(10,2)  NOT NULL,
            discount    DECIMAL(10,2)  DEFAULT 0.00,
            old_pending DECIMAL(10,2)  NOT NULL,
            new_pending DECIMAL(10,2)  NOT NULL,
            created_at  TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
            updated_at  TIMESTAMP      DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
            INDEX idx_payments_customer (customer_id),
            INDEX idx_payments_date     (date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Expenses
        await conn.query(`CREATE TABLE IF NOT EXISTS expenses (
            id          INT            PRIMARY KEY AUTO_INCREMENT,
            date        DATE           NOT NULL,
            description VARCHAR(255)   NOT NULL,
            amount      DECIMAL(10,2)  NOT NULL,
            created_at  TIMESTAMP      DEFAULT CURRENT_TIMESTAMP,
            INDEX idx_expenses_date (date)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);

        // Seed default user only if no users exist
        const [users] = await conn.query('SELECT COUNT(*) as cnt FROM users');
        if (users[0].cnt === 0) {
            const salt = await bcrypt.genSalt(10);
            const hash = await bcrypt.hash('1199', salt);
            await conn.query(
                'INSERT IGNORE INTO users (username, password_hash, full_name) VALUES (?, ?, ?)',
                ['nithivinthi', hash, 'Nithivinthi']
            );
            console.log('✅ Default user seeded');
        }

        console.log('✅ All tables ready');
    } finally {
        conn.release();
    }
}

// ─── Initialize ─────────────────────────────────────────────────────────────
async function initDatabase() {
    try {
        // Test connection
        const conn = await pool.getConnection();
        conn.release();
        console.log('✅ MySQL connected successfully');
        await createTables();
    } catch (err) {
        console.error('❌ MySQL connection failed:', err.message);
        console.error('👉 Check DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME in .env');
        process.exit(1);
    }
}

// ─── db wrapper – same API as before (mysql2/promise natively matches it) ───
const db = {
    /**
     * query(sql, params) → [rows] for SELECT, [ResultSetHeader] for mutating queries
     * ResultSetHeader has .insertId and .affectedRows
     */
    query(sql, params = []) {
        return pool.query(sql, params);
    },

    /**
     * getConnection() → PoolConnection with .query(), .beginTransaction(),
     *                    .commit(), .rollback(), .release()
     */
    async getConnection() {
        return pool.getConnection();
    },

    // Kept for backwards-compat (no-op with mysql2 – pool manages persistence)
    save() { },

    // Expose pool for advanced use
    getPool() {
        return pool;
    }
};

// Initialize on import
const initPromise = initDatabase();

export { initPromise };
export default db;
