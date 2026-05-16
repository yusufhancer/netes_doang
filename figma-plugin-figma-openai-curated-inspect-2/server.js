require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');

const app = express();
const PORT = process.env.PORT || 3000;

const dbConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'db_presensi',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
};

const pool = mysql.createPool(dbConfig);

app.use(express.static(path.join(__dirname, '.')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(
  session({
    secret: process.env.SESSION_SECRET || 'sihadir-secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 24 * 60 * 60 * 1000,
    },
  })
);

const classMap = {
  '10': 'X PPLG 1',
  '11': 'X PPLG 2',
  '12': 'X PPLG 3',
  'x-pplg-1': 'X PPLG 1',
  'x-pplg-2': 'X PPLG 2',
  'x-pplg-3': 'X PPLG 3',
};

async function query(sql, params) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function findOrCreateClass(classValue) {
  const className = classMap[classValue] || classValue;
  const rows = await query('SELECT id FROM classes WHERE name = ?', [className]);
  if (rows.length > 0) return rows[0].id;

  const result = await query('INSERT INTO classes (name) VALUES (?)', [className]);
  return result.insertId;
}

async function findUserByUsernameOrEmail(identifier) {
  const rows = await query(
    'SELECT id, name, username, email, password_hash AS passwordHash, role FROM users WHERE username = ? OR email = ? LIMIT 1',
    [identifier, identifier]
  );
  return rows[0] || null;
}

function normalizeClassValue(value) {
  return classMap[value] || value;
}

async function getUserClass(userId) {
  const rows = await query(
    `SELECT uc.class_id, c.name AS class_name
     FROM user_classes uc
     JOIN classes c ON c.id = uc.class_id
     WHERE uc.user_id = ?
     LIMIT 1`,
    [userId]
  );
  return rows[0] || null;
}

async function getSessionUser(req) {
  if (!req.session.user) return null;
  return req.session.user;
}

app.post('/api/register', async (req, res) => {
  try {
    const nis = (req.body.nis || '').trim();
    const name = (req.body.nama || '').trim();
    const kelasValue = req.body.kelas;
    const password = req.body.password;

    if (!nis || !name || !kelasValue || !password) {
      return res.redirect('/registrasi.html?error=missing');
    }

    const classId = await findOrCreateClass(kelasValue);
    const passwordHash = await bcrypt.hash(password, 10);
    const email = `${nis}@sihadir.local`;

    const [existingUser] = await query('SELECT id FROM users WHERE username = ? OR email = ? LIMIT 1', [nis, email]);
    if (existingUser) {
      return res.redirect('/registrasi.html?error=exists');
    }

    const result = await query(
      'INSERT INTO users (name, username, email, password_hash, role) VALUES (?, ?, ?, ?, ?)',
      [name, nis, email, passwordHash, 'pelajar']
    );

    await query(
      'INSERT INTO user_classes (user_id, class_id, role_in_class, absen_number) VALUES (?, ?, ?, NULL)',
      [result.insertId, classId, 'pelajar']
    );

    return res.redirect('/login.html?registered=1');
  } catch (error) {
    console.error(error);
    return res.redirect('/registrasi.html?error=server');
  }
});

app.post('/api/login', async (req, res) => {
  try {
    const nis = (req.body.nis || '').trim();
    const password = req.body.password || '';
    const requestedRole = req.body.role || '';

    if (!nis || !password) {
      return res.redirect(req.headers.referer || '/login.html');
    }

    const user = await findUserByUsernameOrEmail(nis);
    if (!user) {
      return res.redirect(req.headers.referer || '/login.html');
    }

    const passwordMatches = await bcrypt.compare(password, user.passwordHash);
    if (!passwordMatches) {
      return res.redirect(req.headers.referer || '/login.html');
    }

    if (requestedRole && requestedRole !== user.role && !(requestedRole === 'ketua-kelas' && user.role === 'ketua_kelas')) {
      return res.redirect(req.headers.referer || '/login.html');
    }

    req.session.user = {
      id: user.id,
      name: user.name,
      role: user.role,
      username: user.username,
    };

    if (user.role === 'guru') {
      return res.redirect('/dashboard-guru.html');
    }

    if (user.role === 'ketua_kelas') {
      return res.redirect('/dashboard-ketua.html');
    }

    return res.redirect('/dashboard.html');
  } catch (error) {
    console.error(error);
    return res.redirect(req.headers.referer || '/login.html');
  }
});

function requireLogin(req, res, next) {
  if (!req.session.user) {
    return res.redirect('/login.html');
  }
  return next();
}

app.post('/api/attendance', requireLogin, async (req, res) => {
  try {
    const user = await getSessionUser(req);
    if (!user) {
      return res.redirect('/login.html');
    }

    if (!['pelajar', 'ketua_kelas'].includes(user.role)) {
      return res.redirect('/login.html');
    }

    const status = req.body.status;
    const notes = (req.body.catatan || '').trim();

    if (!status) {
      return res.redirect(req.headers.referer || '/absen.html');
    }

    if ((status === 'sakit' || status === 'izin') && !notes) {
      return res.redirect(req.headers.referer || '/absen.html');
    }

    const userClass = await getUserClass(user.id);
    if (!userClass) {
      return res.redirect(req.headers.referer || '/absen.html');
    }

    await query(
      'INSERT INTO attendances (user_id, class_id, full_name, status, notes, approval_status, approved_by) VALUES (?, ?, ?, ?, ?, ?, NULL)',
      [user.id, userClass.class_id, user.name, status, notes || null, 'pending']
    );

    if (user.role === 'ketua_kelas') {
      return res.redirect('/konfirmasi-ketua.html');
    }

    return res.redirect('/konfirmasi.html');
  } catch (error) {
    console.error(error);
    return res.redirect(req.headers.referer || '/absen.html');
  }
});

app.get('/api/logout', (req, res) => {
  req.session.destroy(() => {
    res.redirect('/login.html');
  });
});

app.listen(PORT, () => {
  console.log(`SIHADIR backend berjalan di http://localhost:${PORT}`);
});
