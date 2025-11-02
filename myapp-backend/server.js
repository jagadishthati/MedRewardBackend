const express = require('express');
const { Pool } = require('pg');
const app = express();

app.use(express.json());

// 1️⃣ Connect to Neon
const pool = new Pool({
  connectionString: 'postgresql://neondb_owner:npg_R8K0tAnQYOXz@ep-green-hill-a1wxdrj2-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
  ssl: { rejectUnauthorized: false },
});

// 2️⃣ Check connection
pool.connect()
  .then(() => console.log('Connected to Neon Database ✅'))
  .catch(err => console.error('Database connection error', err.stack));


// 3️⃣ CREATE (add new medication)
app.post('/medications', async (req, res) => {
  const { patient_name, medicine_name, dosage, frequency, start_date, end_date } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO medications (patient_name, medicine_name, dosage, frequency, start_date, end_date) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [patient_name, medicine_name, dosage, frequency, start_date, end_date]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// 4️⃣ READ (get all medications)
app.get('/medications', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM medications ORDER BY id ASC');
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// 5️⃣ UPDATE (edit medication)
app.put('/medications/:id', async (req, res) => {
  const { id } = req.params;
  const { patient_name, medicine_name, dosage, frequency, start_date, end_date } = req.body;
  try {
    const result = await pool.query(
      'UPDATE medications SET patient_name=$1, medicine_name=$2, dosage=$3, frequency=$4, start_date=$5, end_date=$6 WHERE id=$7 RETURNING *',
      [patient_name, medicine_name, dosage, frequency, start_date, end_date, id]
    );
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// 6️⃣ DELETE (remove medication)
app.delete('/medications/:id', async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query('DELETE FROM medications WHERE id=$1', [id]);
    res.json({ message: 'Medication deleted successfully' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});


// 7️⃣ Start server
app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});
