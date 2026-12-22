# Blushly

A private chat app: messages, photos, editing, pins and dark mode. No coding needed to run it. These steps are for Windows.

## First time only

**1. Install two free programs** (click Next until finished)
- Node.js, "LTS" version: https://nodejs.org
- Visual Studio Code: https://code.visualstudio.com

**2. Get the project**
On the GitHub page press the green **Code** button, then **Download ZIP**. Right-click the ZIP and choose **Extract All**.

**3. Create a free database**
1. Sign up at https://www.mongodb.com/atlas and create a **Free** cluster.
2. **Database Access**: add a user with a password (letters and numbers only). Write both down.
3. **Network Access**: click **Add IP Address**, then **Add Current IP Address**.
4. **Clusters > Connect > Drivers**: copy the line starting with `mongodb+srv://`.

**4. Create the settings file**
1. In VS Code choose **File > Open Folder** and pick the folder that contains `client` and `server`.
2. Right-click the `server` folder, choose **New File**, and name it exactly `.env`
3. Paste these lines:

```
PORT=5000
MONGO_URI=paste-your-database-line-here
JWT_SECRET=type-a-long-random-sentence-of-your-own
CLIENT_URL=http://localhost:5173
```

4. In your database line, replace `<db_password>` (including `<` and `>`) with your password, and type `blushly` between `.net/` and `?`.
5. Press **Ctrl + S**. Never share or upload this file.

## Start the app

Choose **Terminal > New Terminal**. Type each line and press Enter:

```
cd server
npm.cmd install
npm.cmd start
```

Wait for `Blushly API on 5000`. Press **+** to open a second terminal:

```
cd client
npm.cmd install
npm.cmd run dev
```

Open http://localhost:5173 and sign up. To try chatting, open a private window and make a second account.

Next time you can skip the two `install` lines. To stop, press **Ctrl + C** in both terminals.

## If something goes wrong

| You see | What to do |
|---|---|
| `bad auth` | Username or password in `.env` is wrong |
| `ENOTFOUND` | The database line was copied wrong |
| `Could not connect to any servers` | Repeat the Network Access step |
| `Set MONGO_URI and JWT_SECRET` | `.env` is missing, misnamed or not saved |
| `Cannot find path` | You are in the wrong folder. Open a new terminal |
| `EADDRINUSE` | It is already running in another terminal |

This runs on your own computer only. Friends on other phones cannot use it until it is put online.