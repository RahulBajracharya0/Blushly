import express from 'express';
import cors from 'cors';
import http from 'http';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';

const { PORT = 5000, MONGO_URI, JWT_SECRET, CLIENT_URL } = process.env;
if (!MONGO_URI || !JWT_SECRET) throw new Error('Set MONGO_URI and JWT_SECRET in .env');

const { Schema, model, isValidObjectId } = mongoose;
const User = model('User', new Schema({
  name: { type: String, required: true, maxlength: 40 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  bio: { type: String, default: '', maxlength: 160 },
  avatar: { type: String, default: '🌸', maxlength: 8 },
  photo: { type: String, default: '' },
}));
const Message = model('Message', new Schema({
  from: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  to: { type: Schema.Types.ObjectId, ref: 'User', index: true },
  text: { type: String, default: '', maxlength: 2000 },
  image: String,
  edited: Boolean,
  read: { type: Boolean, default: false },
}, { timestamps: true }));

const app = express();
app.use(cors({ origin: CLIENT_URL }), express.json({ limit: '600kb' }));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: CLIENT_URL } });

const wrap = fn => (req, res) => fn(req, res).catch(e => {
  console.error(e); res.status(500).json({ error: 'Something went wrong' });
});
const session = u => ({ token: jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '7d' }),
  user: { _id: u.id, name: u.name, email: u.email, bio: u.bio, avatar: u.avatar, photo: u.photo } });
const auth = (req, res, next) => {
  try { req.uid = jwt.verify((req.headers.authorization || '').slice(7), JWT_SECRET).id; next(); }
  catch { res.status(401).json({ error: 'Please log in again' }); }
};

app.post('/api/register', wrap(async (req, res) => {
  const { name, email, password } = req.body;
  if (![name, email, password].every(v => typeof v === 'string' && v.trim()) || password.length < 6)
    return res.status(400).json({ error: 'Name, email and a 6+ character password are required' });
  if (await User.exists({ email: email.trim().toLowerCase() }))
    return res.status(409).json({ error: 'That email is already registered' });
  res.json(session(await User.create({ name: name.trim().slice(0, 40), email, password: await bcrypt.hash(password, 10) })));
}));
// Block an address for 15 minutes after 5 wrong passwords for one email
const fails = new Map();
const WINDOW = 15 * 60 * 1000;
app.post('/api/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const key = req.ip + ' ' + String(email).trim().toLowerCase();
  let f = fails.get(key);
  if (!f || Date.now() - f.since > WINDOW) f = { count: 0, since: Date.now() };
  if (f.count >= 5) return res.status(429).json({ error: 'Too many attempts. Try again in 15 minutes.' });
  f.count++; // counted before the password check, so parallel guesses count too
  fails.set(key, f);
  const u = await User.findOne({ email: String(email).trim().toLowerCase() }).select('+password');
  if (!u || !(await bcrypt.compare(String(password), u.password)))
    return res.status(401).json({ error: 'Wrong email or password' });
  fails.delete(key);
  res.json(session(u));
}));
app.put('/api/me', auth, wrap(async (req, res) => {
  const patch = {};
  for (const k of ['name', 'bio', 'avatar']) if (typeof req.body[k] === 'string') patch[k] = req.body[k].trim();
  const { photo } = req.body;
  if (photo !== undefined) {
    if (!(typeof photo === 'string' && photo.length < 60000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(photo)))
      return res.status(400).json({ error: 'That photo is too large or not supported' });
    patch.photo = photo;
  }
  const u = await User.findByIdAndUpdate(req.uid, patch, { new: true, runValidators: true });
  io.emit('refresh');
  res.json(session(u).user);
}));
app.get('/api/users', auth, wrap(async (req, res) => {
  const users = await User.find({ _id: { $ne: req.uid } }).select('name bio photo').lean();
  const list = await Promise.all(users.map(async u => ({
    ...u,
    online: io.sockets.adapter.rooms.has(String(u._id)),
    last: await Message.findOne({ $or: [{ from: req.uid, to: u._id }, { from: u._id, to: req.uid }] }).sort('-createdAt').select('-image').lean(),
    unread: await Message.countDocuments({ from: u._id, to: req.uid, read: false }),
  })));
  res.json(list.sort((a, b) => (b.last?.createdAt || 0) - (a.last?.createdAt || 0)));
}));
app.get('/api/messages/:id', auth, wrap(async (req, res) => {
  const other = req.params.id;
  if (!isValidObjectId(other)) return res.status(400).json({ error: 'Bad id' });
  const seen = await Message.updateMany({ from: other, to: req.uid, read: false }, { read: true });
  if (seen.modifiedCount) io.to(other).emit('refresh');
  const msgs = await Message.find({ $or: [{ from: req.uid, to: other }, { from: other, to: req.uid }] }).sort('-createdAt').limit(100);
  res.json(msgs.reverse());
}));
app.post('/api/messages/:id', auth, wrap(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 2000);
  const { image } = req.body;
  if (image !== undefined && !(typeof image === 'string' && image.length < 500000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(image)))
    return res.status(400).json({ error: 'That photo is too large or not supported' });
  if ((!text && !image) || !isValidObjectId(req.params.id) || !(await User.exists({ _id: req.params.id })))
    return res.status(400).json({ error: 'Cannot send that message' });
  const msg = await Message.create({ from: req.uid, to: req.params.id, text, image });
  io.to(req.params.id).to(req.uid).emit('refresh');
  res.json(msg);
}));
app.put('/api/messages/:id', auth, wrap(async (req, res) => {
  const text = String(req.body.text || '').trim().slice(0, 2000);
  if (!text || !isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Cannot edit that message' });
  const m = await Message.findOneAndUpdate({ _id: req.params.id, from: req.uid }, { text, edited: true });
  if (!m) return res.status(404).json({ error: 'Message not found' });
  io.to(String(m.to)).to(req.uid).emit('refresh');
  res.json({ ok: true });
}));
app.delete('/api/messages/:id', auth, wrap(async (req, res) => {
  if (!isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Bad id' });
  const m = await Message.findOneAndDelete({ _id: req.params.id, from: req.uid });
  if (m) io.to(String(m.to)).to(req.uid).emit('refresh');
  res.json({ ok: true });
}));

io.use((s, next) => {
  try { s.uid = jwt.verify(s.handshake.auth.token, JWT_SECRET).id; next(); }
  catch { next(new Error('unauthorized')); }
});
io.on('connection', s => {
  s.join(s.uid); io.emit('refresh');
  s.on('typing', to => typeof to === 'string' && io.to(to).emit('typing', s.uid));
  s.on('disconnect', () => io.emit('refresh'));
});

await mongoose.connect(MONGO_URI);
server.listen(PORT, () => console.log(`Blushly API on ${PORT}`));