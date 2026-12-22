import { Fragment, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
async function api(path, token, method = 'GET', body) {
  const r = await fetch(API + '/api' + path, {
    method, body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
  });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error);
  return data;
}


const paths = {
  Messages: 'M4 5h16v11H9l-5 4z',
  People: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 7M18 15a7 7 0 0 1 4 6',
  You: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  New: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  Pin: 'M8 3h8l-1 7 3 4H6l3-4zM12 14v7',
};
const Icon = ({ name }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;

export default function App() {
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('blushly') || 'null'));
  const save = s => { s ? localStorage.setItem('blushly', JSON.stringify(s)) : localStorage.removeItem('blushly'); setSession(s); };
  return session ? <Chat session={session} save={save} /> : <Auth save={save} />;
}

function Auth({ save }) {
  const [isNew, setNew] = useState(false);
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    try { save(await api(isNew ? '/register' : '/login', null, 'POST', Object.fromEntries(new FormData(e.target)))); }
    catch (err) { setError(err.message); }
  }
  return (
    <form className="app card" onSubmit={submit}>
      <h1>Blushly</h1><p>Sign in to your messages</p>
      {isNew && <input name="name" placeholder="Your name" required />}
      <input name="email" type="email" placeholder="you@example.com" required />
      <input name="password" type="password" placeholder="Password (6+ characters)" minLength="6" required />
      {error && <p role="alert">{error}</p>}
      <button>{isNew ? 'Create account' : 'Log in'}</button>
      <button type="button" className="link" onClick={() => { setNew(!isNew); setError(''); }}>
        {isNew ? 'I already have an account' : 'New here? Sign up'}
      </button>
    </form>
  );
}

function Chat({ session: { token, user }, save }) {
  const [people, setPeople] = useState([]);
  const [activeId, setActive] = useState(null);
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(null);
  const [query, setQuery] = useState('');
  const [typing, setTyping] = useState(null);
  const [tab, setTab] = useState('Messages');
  const [note, setNote] = useState('');
  const [filter, setFilter] = useState('All');
  const [pins, setPins] = useState(() => JSON.parse(localStorage.getItem('pins-' + user._id) || '[]'));
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const socket = useRef(); const end = useRef(); const timer = useRef();
  const active = people.find(p => p._id === activeId);
  const fail = e => e.message === 'Please log in again' ? save(null) : setError(e.message);

  useEffect(() => {
    const s = io(API, { auth: { token } });
    socket.current = s;
    s.on('refresh', () => setTick(t => t + 1));
    s.on('typing', id => {
      setTyping(id); clearTimeout(timer.current);
      timer.current = setTimeout(() => setTyping(null), 1500);
    });
    return () => s.disconnect();
  }, [token]);

  useEffect(() => {
    let stale = false;
    (async () => {
      if (activeId) {
        const m = await api('/messages/' + activeId, token);
        if (!stale) setMessages(m);
      }
      const p = await api('/users', token);
      if (!stale) setPeople(p);
    })().catch(fail);
    return () => { stale = true; };
  }, [activeId, tick]);

  useEffect(() => { setEditing(null); setText(''); }, [activeId]);
  useEffect(() => { end.current?.scrollIntoView(); }, [messages.length, activeId, typing]);

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    try {
      await api('/messages/' + (editing || activeId), token, editing ? 'PUT' : 'POST', { text });
      setText(''); setEditing(null); setError('');
    }
    catch (err) { fail(err); }
  }
  async function sendPhoto(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const scale = Math.min(1, 900 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * scale; c.height = img.height * scale;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      await api('/messages/' + activeId, token, 'POST', { image: c.toDataURL('image/jpeg', 0.7) });
      setError('');
    } catch (err) { fail(err); }
  }
  async function setPhoto(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const img = await createImageBitmap(file);
      const side = Math.min(img.width, img.height);
      const c = document.createElement('canvas');
      c.width = c.height = 160;
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 160, 160);
      g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 160, 160);
      const u = await api('/me', token, 'PUT', { photo: c.toDataURL('image/jpeg', 0.8) });
      save({ token, user: u }); setNote('Photo updated');
    } catch (err) { setNote(err.message); }
  }
  async function saveProfile(e) {
    e.preventDefault();
    try {
      const u = await api('/me', token, 'PUT', Object.fromEntries(new FormData(e.target)));
      save({ token, user: u }); setNote('Saved');
    } catch (err) { fail(err); }
  }

  const open = id => { setMessages([]); setText(''); setError(''); setActive(id); };
  const unread = people.reduce((n, p) => n + p.unread, 0);
  const list = people.filter(p => p.name.toLowerCase().includes(query.toLowerCase()) &&
    (tab === 'People' || (p.last && (filter === 'All' || (filter === 'Unread' ? p.unread > 0 : pins.includes(p._id))))));
  const go = t => { setTab(t); setNote(''); setQuery(''); setActive(null); };
  const face = p => <span className="avatar">{p.photo ? <img src={p.photo} alt="" /> : p.name[0].toUpperCase()}{p.online && <i />}</span>;
  const togglePin = id => {
    const next = pins.includes(id) ? pins.filter(x => x !== id) : [...pins, id];
    setPins(next); localStorage.setItem('pins-' + user._id, JSON.stringify(next));
  };
  const time = d => new Date(d).toLocaleDateString() === new Date().toLocaleDateString()
    ? new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short' });
  const day = d => new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <div className={`app ${dark ? 'dark' : ''} ${activeId ? 'open' : ''}`}>
      <aside>
        <div className="top">
          <h1>Blushly</h1>
          <button className="round" aria-label="New chat" onClick={() => go('People')}><Icon name="New" /></button>
        </div>
        <div className="scroll">
          {tab === 'Messages' && <>
            <h2>Vibes nearby <small className="badge">{people.filter(p => p.online).length} active</small></h2>
            <div className="vibes">
              <button onClick={() => go('You')}><span className="avatar you">{user.photo ? <img src={user.photo} alt="" /> : 'You'}</span><b>Set vibe</b></button>
              {people.filter(p => p.online).map(p => <button key={p._id} onClick={() => open(p._id)}>{face(p)}<b>{p.name.split(' ')[0]}</b><small>{p.bio}</small></button>)}
            </div>
          </>}
          {tab !== 'You' && <>
            <input placeholder="Search" value={query} onChange={e => setQuery(e.target.value)} />
            {tab === 'Messages' && (<div className="chips">
              {['All', 'Unread', 'Pinned'].map(f => <button key={f} className={f === filter ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>)}
            </div>)}
            <h2>{tab} <small>{list.length} {tab === 'People' ? 'people' : list.length === 1 ? 'thread' : 'threads'}</small></h2>
            <div className="list">
              {list.map(p => (
                <button key={p._id} className={p._id === activeId ? 'row on' : 'row'} onClick={() => open(p._id)}>
                  {face(p)}
                  <span className="who"><b>{p.name}{pins.includes(p._id) && <Icon name="Pin" />}</b><small>{tab === 'People' ? p.bio || 'Available' : p.last.text || 'Photo'}</small></span>
                  <span className="meta">{p.last && <time>{time(p.last.createdAt)}</time>}{p.unread > 0 && <em>{p.unread}</em>}</span>
                </button>
              ))}
              {!list.length && <p className="empty">{tab === 'People' ? 'No one found' : 'No chats here. Tap New chat.'}</p>}
            </div>
          </>}
          {tab === 'You' && <Profile user={user} note={note} dark={dark} setPhoto={setPhoto} saveProfile={saveProfile}
            toggle={() => { localStorage.setItem('theme', dark ? 'light' : 'dark'); setDark(!dark); }} logout={() => save(null)} />}
        </div>
        {tab === 'Messages' && <button className="primary fab" onClick={() => go('People')}>New chat</button>}
        <nav>
          {['Messages', 'People', 'You'].map(t => <button key={t} className={t === tab ? 'on' : ''} onClick={() => go(t)}><Icon name={t} />{t}{t === 'Messages' && unread > 0 && ` (${unread})`}</button>)}
        </nav>
      </aside>
      <main>
        {!active ? <p className="empty">Select a conversation</p> : <>
          <header>
            <button className="back" onClick={() => setActive(null)}>Back</button>
            <span><b>{active.name}</b><small>{typing === activeId ? 'typing…' : active.online ? 'online' : 'offline'}</small></span>
            <button className="pin" onClick={() => togglePin(active._id)}>{pins.includes(active._id) ? 'Unpin' : 'Pin'}</button>
          </header>
          <section>
            {messages.map((m, n) => {
              const mine = m.from === user._id;
              return <Fragment key={m._id}>
                {(n === 0 || day(m.createdAt) !== day(messages[n - 1].createdAt)) && <div className="day">{day(m.createdAt)}</div>}
                <div className={mine ? 'msg mine' : 'msg'}>
                  {m.image && <img src={m.image} alt="Shared photo" onLoad={() => end.current?.scrollIntoView()} />}
                  {m.text}
                  <small>
                    {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {m.edited && ' · Edited'}
                    {mine && (m.read ? ' · Read' : ' · Sent')}
                    {m.text && <button onClick={() => navigator.clipboard.writeText(m.text)}>Copy</button>}
                    {mine && m.text && <button onClick={() => { setEditing(m._id); setText(m.text); }}>Edit</button>}
                    {mine && <button onClick={() => api('/messages/' + m._id, token, 'DELETE').catch(fail)}>Delete</button>}
                  </small>
                </div>
              </Fragment>;
            })}
            {typing === activeId && <div className="msg dots" aria-label="typing"><i /><i /><i /></div>}
            <div ref={end} />
          </section>
          {error && <p role="alert">{error}</p>}
          <form className="send" onSubmit={send}>
            {editing
              ? <button type="button" onClick={() => { setEditing(null); setText(''); }}>Cancel</button>
              : <label className="attach">Photo<input type="file" accept="image/*" hidden onChange={sendPhoto} /></label>}
            <input value={text} maxLength="2000" placeholder="Write a message"
              onChange={e => { setText(e.target.value); socket.current.emit('typing', activeId); }} />
            <button className="primary">{editing ? 'Save' : 'Send'}</button>
          </form>
        </>}
      </main>
    </div>
  );
}

function Profile({ user, note, dark, setPhoto, saveProfile, toggle, logout }) {
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio || '');
  const changed = name !== user.name || bio !== (user.bio || '');
  return <>
    <div className="hero">
      <div className="cover" />
      <label className="photo">
        <span className="avatar">{user.photo ? <img src={user.photo} alt="Your photo" /> : user.name[0].toUpperCase()}</span>
        <span className="change">Change photo</span>
        <input type="file" accept="image/*" className="hide" onChange={setPhoto} />
      </label>
      <h2>{name || 'Your name'}</h2>
      <p>{bio || 'Add a vibe so friends know what you are up to'}</p>
      <small>{user.email}</small>
    </div>
    <form className="panel" onSubmit={saveProfile}>
      <label>Name<input name="name" value={name} onChange={e => setName(e.target.value)} required maxLength="40" /></label>
      <label>Your vibe<input name="bio" value={bio} onChange={e => setBio(e.target.value)} maxLength="160" placeholder="What are you up to?" /></label>
      <small className="count">{bio.length}/160</small>
      <div className="presets">
        {['Free to chat', 'Busy right now', 'Studying', 'At work', 'Listening to music'].map(v =>
          <button type="button" key={v} className={bio === v ? 'on' : ''} onClick={() => setBio(v)}>{v}</button>)}
      </div>
      <button className="primary" disabled={!changed}>Save changes</button>
      {note && <p role="status">{note}</p>}
    </form>
    <div className="panel">
      <button type="button" className="setting" role="switch" aria-checked={dark} onClick={toggle}>Dark mode<span className="switch" /></button>
      <button type="button" className="setting danger" onClick={logout}>Log out</button>
    </div>
  </>;
}