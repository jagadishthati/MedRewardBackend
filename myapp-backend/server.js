const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs'); // Changed to bcryptjs for better Windows compatibility
const app = express();

app.use(express.json());

// Enable CORS for Flutter Web
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept');
  
  // Handle preflight requests
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  
  next();
});

// 1️⃣ Connect to Neon with better error handling
const pool = new Pool({
  connectionString: 'postgresql://neondb_owner:npg_R8K0tAnQYOXz@ep-green-hill-a1wxdrj2-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require',
  ssl: { rejectUnauthorized: false },
  max: 20, // Maximum number of clients in the pool
  idleTimeoutMillis: 30000, // Close idle clients after 30 seconds
  connectionTimeoutMillis: 10000, // Return an error after 10 seconds if connection could not be established
});

// 2️⃣ Handle pool errors
pool.on('error', (err, client) => {
  console.error('Unexpected error on idle client', err);
});

// 3️⃣ Test connection
pool.query('SELECT NOW()')
  .then(() => console.log('Connected to Neon Database ✅'))
  .catch(err => console.error('Database connection error:', err.message));

// 3️⃣ SIGNUP API - Email/Password
app.post('/auth/signup/email', async (req, res) => {
  const { full_name, date_of_birth, gender, email, password } = req.body;
  
  try {
    // Validate required fields
    if (!full_name || !date_of_birth || !gender || !email || !password) {
      return res.status(400).json({ 
        error: 'All fields are required',
        success: false 
      });
    }

    // Validate password length
    if (password.length < 6) {
      return res.status(400).json({ 
        error: 'Password must be at least 6 characters',
        success: false 
      });
    }

    // Check if email already exists
    const existingUser = await pool.query(
      'SELECT id FROM users WHERE email = $1',
      [email]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({ 
        error: 'Email already registered',
        success: false 
      });
    }

    // Hash password
    const saltRounds = 10;
    const password_hash = await bcrypt.hash(password, saltRounds);

    // Insert user into database
    const result = await pool.query(
      `INSERT INTO users 
       (full_name, date_of_birth, gender, email, password_hash, auth_method, is_verified) 
       VALUES ($1, $2, $3, $4, $5, $6, $7) 
       RETURNING id, full_name, email, gender, date_of_birth, auth_method, created_at`,
      [full_name, date_of_birth, gender, email, password_hash, 'email', false]
    );

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: result.rows[0]
    });

  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ 
      error: 'Failed to register user',
      success: false 
    });
  }
});

// 4️⃣ SIGNUP API - Phone Number/OTP
app.post('/auth/signup/phone', async (req, res) => {
  const { full_name, date_of_birth, gender, phone_number, otp } = req.body;
  
  try {
    // Validate required fields
    if (!full_name || !date_of_birth || !gender || !phone_number || !otp) {
      return res.status(400).json({ 
        error: 'All fields are required',
        success: false 
      });
    }

    // Check if phone number already exists
    const existingUser = await pool.query(
      'SELECT id FROM users WHERE phone_number = $1',
      [phone_number]
    );

    if (existingUser.rows.length > 0) {
      return res.status(409).json({ 
        error: 'Phone number already registered',
        success: false 
      });
    }

    // Verify OTP (check if OTP is valid and not expired)
    const otpCheck = await pool.query(
      `SELECT * FROM otp_verifications 
       WHERE phone_number = $1 
       AND otp_code = $2 
       AND is_used = false 
       AND expires_at > NOW()
       ORDER BY created_at DESC 
       LIMIT 1`,
      [phone_number, otp]
    );

    if (otpCheck.rows.length === 0) {
      return res.status(400).json({ 
        error: 'Invalid or expired OTP',
        success: false 
      });
    }

    // Mark OTP as used
    await pool.query(
      'UPDATE otp_verifications SET is_used = true WHERE id = $1',
      [otpCheck.rows[0].id]
    );

    // Insert user into database
    const result = await pool.query(
      `INSERT INTO users 
       (full_name, date_of_birth, gender, phone_number, auth_method, is_verified) 
       VALUES ($1, $2, $3, $4, $5, $6) 
       RETURNING id, full_name, phone_number, gender, date_of_birth, auth_method, created_at`,
      [full_name, date_of_birth, gender, phone_number, 'phone', true]
    );

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      user: result.rows[0]
    });

  } catch (err) {
    console.error('Signup error:', err);
    res.status(500).json({ 
      error: 'Failed to register user',
      success: false 
    });
  }
});

// 5️⃣ SEND OTP API (for phone signup)
app.post('/auth/send-otp', async (req, res) => {
  const { phone_number } = req.body;
  
  try {
    if (!phone_number) {
      return res.status(400).json({ 
        error: 'Phone number is required',
        success: false 
      });
    }

    // Generate 6-digit OTP
    const otp_code = Math.floor(100000 + Math.random() * 900000).toString();
    
    // Set expiry time (5 minutes from now)
    const expires_at = new Date(Date.now() + 5 * 60 * 1000);

    // Store OTP in database
    await pool.query(
      `INSERT INTO otp_verifications (phone_number, otp_code, expires_at) 
       VALUES ($1, $2, $3)`,
      [phone_number, otp_code, expires_at]
    );

    // TODO: Send OTP via SMS service (Twilio, AWS SNS, etc.)
    console.log(`OTP for ${phone_number}: ${otp_code}`);

    res.status(200).json({
      success: true,
      message: 'OTP sent successfully',
      // Remove this in production - only for testing
      otp: otp_code
    });

  } catch (err) {
    console.error('OTP error:', err);
    res.status(500).json({ 
      error: 'Failed to send OTP',
      success: false 
    });
  }
});

// 6️⃣ LOGIN API - Email/Password
app.post('/auth/login/email', async (req, res) => {
  const { email, password } = req.body;
  
  try {
    if (!email || !password) {
      return res.status(400).json({ 
        error: 'Email and password are required',
        success: false 
      });
    }

    // Find user by email
    const result = await pool.query(
      'SELECT * FROM users WHERE email = $1 AND auth_method = $2',
      [email, 'email']
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ 
        error: 'Invalid email or password',
        success: false 
      });
    }

    const user = result.rows[0];

    // Compare password with hash
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);

    if (!isPasswordValid) {
      return res.status(401).json({ 
        error: 'Invalid email or password',
        success: false 
      });
    }

    // Return user data (without password hash)
    const { password_hash, ...userWithoutPassword } = user;

    res.status(200).json({
      success: true,
      message: 'Login successful',
      user: userWithoutPassword
    });

  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ 
      error: 'Login failed',
      success: false 
    });
  }
});

// 7️⃣ GET USER BY ID
app.get('/users/:id', async (req, res) => {
  const { id } = req.params;
  
  try {
    const result = await pool.query(
      'SELECT id, full_name, email, phone_number, gender, date_of_birth, auth_method, is_verified, created_at FROM users WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ 
        error: 'User not found',
        success: false 
      });
    }

    res.json({
      success: true,
      user: result.rows[0]
    });

  } catch (err) {
    console.error('Get user error:', err);
    res.status(500).json({ 
      error: 'Failed to get user',
      success: false 
    });
  }
});

// Keep your existing medication APIs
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

// 🔍 SEARCH BRAND NAMES (Dynamic query for dropdown suggestions)
app.get('/brand-names', async (req, res) => {
  const query = req.query.query || ''; // get user-typed text
  try {
    let sqlQuery;
    let params;

    if (query.trim() === '') {
      // if user hasn’t typed anything, return limited results
      sqlQuery = 'SELECT id, brand_name FROM medicines ORDER BY brand_name ASC LIMIT 20';
      params = [];
    } else {
      // if user typed something, return matches (case-insensitive)
      sqlQuery = `
        SELECT id, brand_name 
        FROM medicines 
        WHERE LOWER(brand_name) LIKE LOWER($1)
        ORDER BY brand_name ASC
        LIMIT 20
      `;
      params = [`%${query}%`];
    }

    const result = await pool.query(sqlQuery, params);

    res.status(200).json({
      success: true,
      count: result.rows.length,
      brands: result.rows
    });
  } catch (err) {
    console.error('Error fetching brand names:', err);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch brand names'
    });
  }
});

// 8️⃣ Start server
app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});