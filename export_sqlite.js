/**
 * SQLite → MySQL Export Script
 * ─────────────────────────────
 * Run this ONCE to export your SQLite data to a MySQL-compatible SQL file.
 *
 * Usage:
 *   node export_sqlite.js
 *
 * Output:
 *   data/sqlite_export.sql  ← run this file in your MySQL client to import data
 */

import initSqlJs from 'sql.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = path.join(__dirname, 'data', 'database.sqlite');
const OUTPUT_PATH = path.join(__dirname, 'data', 'sqlite_export.sql');

// Tables in dependency order (parents before children)
const TABLES = [
    'users',
    'customers',
    'products',
    'sales',
    'sale_items',
    'purchases',
    'purchase_items',
    'payments',
    'expenses',
];

function escapeValue(val) {
    if (val === null || val === undefined) return 'NULL';
    if (typeof val === 'number') return val;
    // Escape single quotes
    return `'${String(val).replace(/'/g, "''")}'`;
}

async function main() {
    if (!fs.existsSync(DB_PATH)) {
        console.error(`❌ SQLite file not found at: ${DB_PATH}`);
        console.error('   Nothing to export.');
        process.exit(1);
    }

    const SQL = await initSqlJs();
    const buf = fs.readFileSync(DB_PATH);
    const db = new SQL.Database(buf);

    const lines = [
        '-- SQLite → MySQL Export',
        `-- Generated: ${new Date().toISOString()}`,
        '-- Run this file in your MySQL database to import SQLite data.',
        '-- Uses INSERT IGNORE so existing rows are NOT overwritten.',
        '',
        'SET FOREIGN_KEY_CHECKS = 0;',
        '',
    ];

    for (const table of TABLES) {
        // Check if table exists in SQLite
        const tableCheck = db.exec(
            `SELECT name FROM sqlite_master WHERE type='table' AND name='${table}'`
        );
        if (!tableCheck.length || !tableCheck[0].values.length) {
            console.log(`⚠️  Table '${table}' not found in SQLite – skipping`);
            continue;
        }

        const result = db.exec(`SELECT * FROM ${table}`);
        if (!result.length || !result[0].values.length) {
            console.log(`ℹ️  Table '${table}' is empty – skipping`);
            continue;
        }

        const { columns, values } = result[0];
        lines.push(`-- ${table}`);

        for (const row of values) {
            const cols = columns.map(c => `\`${c}\``).join(', ');
            const vals = row.map(escapeValue).join(', ');
            lines.push(`INSERT IGNORE INTO \`${table}\` (${cols}) VALUES (${vals});`);
        }

        lines.push('');
        console.log(`✅ Exported ${values.length} rows from '${table}'`);
    }

    lines.push('SET FOREIGN_KEY_CHECKS = 1;');

    fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
    fs.writeFileSync(OUTPUT_PATH, lines.join('\n'), 'utf8');
    console.log(`\n✅ Export saved to: ${OUTPUT_PATH}`);
    console.log('   Now run this SQL file in your MySQL client (e.g. MySQL Workbench or phpMyAdmin).');
}

main().catch(err => {
    console.error('Export failed:', err);
    process.exit(1);
});
