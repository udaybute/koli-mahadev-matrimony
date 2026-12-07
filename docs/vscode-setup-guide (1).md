# VS Code and Local Setup Guide

Step-by-step setup of your computer for the Koli Mahadev Matrimony project: VS Code, the terminal tools, Docker, Git/GitHub, and your first clone of the repository. Every command is listed. Nothing is assumed except that you can install programs on your computer.

**Written 2026-12-07.** Install commands were checked against the official pages listed under *Sources* at the end. Where I could not confirm something, the step says so.

**This guide does not run the project yet.** The application code starts in Milestone 1. When you finish this guide your computer is ready, your repository exists and holds the planning documents, and you will know the exact commands for each tool. The commands that start the web app, API and database arrive with the M1 `README`; I do not invent them here.

---

## 0. Read this first

### 0.1 Which part do you follow?

| Your computer | Follow |
|---|---|
| **Windows 10 or 11** | Part A, then Part C |
| **Mac** | Part B, then Part C |
| Linux (Ubuntu) | Skip A and B. In Part C use the Ubuntu commands. For Docker use *A6, Option 2* |

### 0.2 What each tool is for

| Tool | What it does for this project |
|---|---|
| **VS Code** | The editor where you read and change code |
| **WSL 2 + Ubuntu** (Windows only) | A real Linux inside Windows. The project's tools are built for Linux, so every project command runs here. The Mac terminal behaves the same way |
| **Git + GitHub** | Version history and the place the code lives; how code moves between us |
| **Node.js (via fnm)** | Runs the web app, the API and the build tools. `fnm` lets the project choose its exact Node version |
| **pnpm** | Installs the project's packages (the brief mandates it) |
| **Docker** | Runs the database (PostgreSQL), Redis, file storage and a test mail inbox in containers |

### 0.3 Machine requirements

- Docker's own requirements list **8 GB RAM** and **hardware virtualization turned on** in the BIOS/UEFI.
- For this project (browser, VS Code, containers and dev servers together) **16 GB RAM is more comfortable**. That is my estimate, not a measured figure.
- Keep roughly **20 GB free disk** for WSL, Docker images and `node_modules` (also an estimate).
- An internet connection. Some downloads are several hundred MB.

### 0.4 How to use the commands

- Copy a command with the **Copy** button on the code block, paste it into the terminal, press **Enter**.
- In the **Ubuntu terminal** paste with **Ctrl + Shift + V** (or right-click). In the Windows PowerShell window, right-click pastes.
- Run commands **one block at a time** and read the result before moving on. Each step says what you should see.
- Words in capitals such as `YOUR_EMAIL` are placeholders. Replace them with your own value (keep the quotation marks).
- When a command asks for your password and you type it, **nothing appears on screen**. That is normal. Type it and press Enter.
- Three kinds of window appear in this guide. Each code block is labelled:
  - **PowerShell (Admin)**: Windows PowerShell started with "Run as administrator".
  - **PowerShell**: a normal PowerShell window.
  - **Terminal**: the Ubuntu window (Windows) or the Terminal app (Mac).

---

## Part A — Windows 10 or 11

### A1. Check your Windows edition, version and virtualization

1. Press **Windows key**, type `PowerShell`, press Enter. A blue window opens (**PowerShell**).
2. Run:

```powershell
systeminfo | findstr /B /C:"OS Name" /C:"OS Version"
```

You should see a line like `OS Name: Microsoft Windows 11 Pro`. Note the **edition**: Home, Pro, Enterprise or Education. You need it in step A6.

3. Check virtualization: press **Ctrl + Shift + Esc** to open Task Manager → **Performance** → **CPU**. At the bottom right, **Virtualization** must say **Enabled**.
   - If it says **Disabled**, restart the computer, open the BIOS/UEFI settings (the key is usually F2, F10, Del or Esc at power-on; it differs by maker), and turn on the option named *Intel Virtualization Technology*, *VT-x*, *SVM Mode* or *AMD-V*. Save and restart. Search the web for "enable virtualization" together with your laptop's model if you cannot find it.

WSL needs Windows 10 version 2004 (build 19041) or higher, or any Windows 11.

### A2. Install VS Code

In **PowerShell**:

```powershell
winget install --id Microsoft.VisualStudioCode -e --source winget
```

Expected: it downloads and ends with `Successfully installed`.

- If `winget` is not recognized or finds no package, download the installer from `https://code.visualstudio.com`, run it and **keep "Add to PATH" ticked** on the Select Additional Tasks page. VS Code needs this for the `code` command used later.

**Close PowerShell and open a new one**, then check:

```powershell
code --version
```

Expected: three lines (version number, commit id, `x64`).

### A3. Install WSL 2 and Ubuntu

1. Press **Windows key**, type `PowerShell`, **right-click** it → **Run as administrator** → **Yes**. (**PowerShell (Admin)**)
2. Run:

```powershell
wsl --install
```

3. When it finishes, **restart the computer** (this is required).

If instead it prints a long help text, WSL is already installed. Then run these two commands:

```powershell
wsl --list --online
```

```powershell
wsl --install -d Ubuntu
```

If the install seems stuck at `0.0%`, press Ctrl + C and run:

```powershell
wsl --install --web-download -d Ubuntu
```

### A4. First start of Ubuntu

After the restart an **Ubuntu** window opens by itself and says it is installing (wait, this takes a few minutes the first time). If it does not open, press **Windows key**, type `Ubuntu`, press Enter.

1. It asks `Enter new UNIX username:`. Type a short lowercase name such as `uday` and press Enter. This is separate from your Windows login.
2. It asks `New password:`. Type a password (nothing appears on screen), Enter, repeat it, Enter. **Remember it**: you need it for `sudo`.
3. You land on a prompt like `uday@LAPTOP:~$`. This is the **Ubuntu terminal** used for the rest of the guide.

Now in a normal **PowerShell** window run:

```powershell
wsl --update
```

```powershell
wsl -l -v
```

Expected: a table with `Ubuntu`, `Running` and **VERSION `2`**.

### A5. Open the right terminal each time

Whenever this guide says **Terminal** on Windows, open the **Ubuntu** app (Start → type `Ubuntu`), or open **Windows Terminal** and pick **Ubuntu** from the drop-down arrow.

Always check the prompt: it must look like `name@computer:~$` and **not** `PS C:\...>`. If you see `PS C:\...>` you are in PowerShell, not Ubuntu.

### A6. Install Docker

Docker runs the database and other services. Choose by the **edition** you noted in A1.

**Option 1 — Docker Desktop (Windows Pro, Enterprise or Education).** Docker's current installation page lists only these editions for the WSL 2 backend.

1. Go to `https://docs.docker.com/desktop/setup/install/windows-install/` and download **Docker Desktop for Windows**.
2. Run `Docker Desktop Installer.exe`. On the Configuration page keep **Use WSL 2 instead of Hyper-V** ticked. Finish and close.
3. Start **Docker Desktop** from the Start menu and accept the subscription terms. (Docker Desktop is free for personal use and for small businesses under 250 employees and 10 million USD annual revenue; other uses need a paid plan.)
4. In Docker Desktop open **Settings → Resources → WSL integration**, switch on **Ubuntu**, click **Apply & restart**.
5. Wait until the whale icon in the Docker Desktop window says it is running.

**Option 2 — Docker Engine inside Ubuntu (any Windows edition, including Home).** Use this if you have **Windows Home**, or if you prefer no Docker Desktop. All commands run in the **Ubuntu terminal**.

1. Check that Ubuntu uses systemd:

```bash
ps -p 1 -o comm=
```

   If it prints `systemd`, continue to step 2. If it prints `init`, enable systemd: run `sudo nano /etc/wsl.conf`, make the file contain exactly these two lines, press **Ctrl + O**, Enter, **Ctrl + X**, then in **PowerShell** run `wsl --shutdown`, reopen Ubuntu and run the check again:

```ini
[boot]
systemd=true
```

2. Download and run Docker's installer script (Docker documents it as suitable for testing and development machines):

```bash
curl -fsSL https://get.docker.com -o get-docker.sh
```

```bash
sudo sh get-docker.sh
```

3. Make sure the Docker service is running and starts automatically:

```bash
sudo systemctl enable --now docker
```

4. Allow your user to run Docker without `sudo`, then remove the downloaded script:

```bash
sudo usermod -aG docker $USER
```

```bash
rm get-docker.sh
```

5. In **PowerShell** run `wsl --shutdown`, then reopen **Ubuntu**. (This makes the new group membership take effect.)

Check Docker in the Ubuntu terminal (both options):

```bash
docker --version
```

```bash
docker compose version
```

```bash
docker run --rm hello-world
```

Expected: two version lines, then a message that includes `Hello from Docker!`.

### A7. Add the VS Code WSL extension

In **PowerShell**:

```powershell
code --install-extension ms-vscode-remote.remote-wsl
```

Expected: `Extension 'ms-vscode-remote.remote-wsl' was successfully installed.`

Part A is done. **Continue with Part C.**

---

## Part B — macOS

### B1. Open Terminal and check your chip

Press **Cmd + Space**, type `Terminal`, press Enter.

```bash
uname -m
```

It prints `arm64` (Apple Silicon: M1, M2, M3, M4…) or `x86_64` (Intel). Remember which.

### B2. Install Apple's command line tools

```bash
xcode-select --install
```

A window appears; click **Install**, accept the licence and wait. If it says the tools are already installed, continue.

### B3. Install Homebrew

Homebrew is the Mac package installer used below.

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

Follow the prompts (it asks for your Mac password and says what it will install). At the end it prints a **Next steps** section. Then run the lines for your chip:

**Apple Silicon (`arm64`):**

```bash
echo 'eval "$(/opt/homebrew/bin/brew shellenv)"' >> ~/.zprofile
```

```bash
eval "$(/opt/homebrew/bin/brew shellenv)"
```

**Intel (`x86_64`):**

```bash
echo 'eval "$(/usr/local/bin/brew shellenv)"' >> ~/.zprofile
```

```bash
eval "$(/usr/local/bin/brew shellenv)"
```

Check:

```bash
brew --version
```

Expected: `Homebrew` followed by a version number.

### B4. Install VS Code, Git, fnm and Docker Desktop

```bash
brew install --cask visual-studio-code
```

```bash
brew install git fnm
```

```bash
brew install --cask docker-desktop
```

(The Homebrew name for Docker Desktop is `docker-desktop`; the older name was `docker`.)

Open **Docker Desktop** from Applications once, accept the terms and wait until it says it is running.

### B5. Check the tools

```bash
code --version
```

```bash
git --version
```

```bash
docker --version
```

```bash
docker compose version
```

Expected: a version from each. If `code` is not found, open VS Code once from Applications, press **Cmd + Shift + P**, type `Shell Command: Install 'code' command in PATH` and run it, then open a new Terminal window.

Part B is done. **Continue with Part C.** In Part C, *Terminal* means the Mac Terminal app. Skip steps marked "Ubuntu only".

---

## Part C — Both systems (run these in the Terminal)

### C1. Update Ubuntu and install base tools (Ubuntu only — Windows and Linux)

One command, one line; it asks for your Ubuntu password once:

```bash
sudo apt update && sudo apt upgrade -y && sudo apt install -y build-essential curl wget git unzip ca-certificates
```

Expected: it finishes without a red `E:` error line. (`build-essential` is needed to compile some native Node packages.)

### C2. Tell Git who you are

Use the **email address of your GitHub account** and your name. Replace the two placeholders.

```bash
git config --global user.name "YOUR NAME"
```

```bash
git config --global user.email "YOUR_EMAIL"
```

```bash
git config --global init.defaultBranch main
```

```bash
git config --global pull.rebase false
```

```bash
git config --global core.autocrlf input
```

(`autocrlf input` keeps Windows line endings out of the repository.)

Check:

```bash
git config --global --list
```

Expected: your name, email and the three settings above.

### C3. Create a GitHub account and an SSH key

1. If you do not have a GitHub account, create one at `https://github.com`. Turn on two-factor authentication under **Settings → Password and authentication**.
2. Make an SSH key so this computer can push code without typing a password every time:

```bash
ssh-keygen -t ed25519 -C "YOUR_EMAIL"
```

   It asks three things: the file location (**just press Enter**), a passphrase (type one and Enter, or press Enter for none) and the passphrase again. A passphrase is safer. With a passphrase you may need to repeat the two commands in step 3 after each restart. With none, GitHub access just works but anyone who obtains the key file can use it.

3. Load the key:

```bash
eval "$(ssh-agent -s)"
```

```bash
ssh-add ~/.ssh/id_ed25519
```

4. Print the public key:

```bash
cat ~/.ssh/id_ed25519.pub
```

   It prints **one long line** starting with `ssh-ed25519` and ending with your email. Select the whole line and copy it.

5. In the browser: GitHub → click your **profile picture** (top right) → **Settings** → **SSH and GPG keys** → **New SSH key**. Title: `My laptop`. Key type: **Authentication Key**. Paste the line into **Key** and click **Add SSH key**.

6. Test:

```bash
ssh -T git@github.com
```

   The first time it asks `Are you sure you want to continue connecting (yes/no/[fingerprint])?`. Compare the fingerprint it shows with the ones GitHub publishes (search "GitHub's SSH key fingerprints" on docs.github.com), then type `yes` and press Enter.

   Expected: `Hi YOUR_USERNAME! You've successfully authenticated, but GitHub does not provide shell access.`

### C4. Install Node.js with fnm

**Mac:** `fnm` is already installed (B4). Add it to your shell and skip to the check below:

```bash
echo 'eval "$(fnm env --use-on-cd --shell zsh)"' >> ~/.zshrc
```

```bash
source ~/.zshrc
```

**Ubuntu (Windows/Linux):**

```bash
curl -fsSL https://fnm.vercel.app/install | bash
```

```bash
source ~/.bashrc
```

Make fnm switch Node versions automatically when you enter the project (it will read the project's `.node-version` file from M1). This adds `--use-on-cd` to the line the installer wrote:

```bash
sed -i 's/fnm env/fnm env --use-on-cd/' ~/.bashrc
```

```bash
source ~/.bashrc
```

**Both systems, install Node 24:**

```bash
fnm install 24
```

```bash
fnm default 24
```

```bash
fnm use 24
```

Check:

```bash
node -v
```

```bash
npm -v
```

Expected: `v24.x.x` and a version number.

**Why 24:** Node 22 stops being supported on 30 April 2027, so a new production project should not start on it. Node 24 is supported until April 2028 and Node 26 until April 2029 (both are LTS releases as of today, per endoflife.date). I will test both in Milestone 1 and pin the winner in the repository's `.node-version` file. Installing 24 now does not lock you in: if M1 chooses 26 you will run one command (`fnm install`) inside the project.

### C5. Install pnpm

pnpm is the package manager the project uses. This installs version **10.28.0**, the version I tested. Milestone 1 will pin the project's own version, and pnpm switches to it automatically.

```bash
curl -fsSL https://get.pnpm.io/install.sh | env PNPM_VERSION=10.28.0 sh -
```

Windows/Linux:

```bash
source ~/.bashrc
```

Mac:

```bash
source ~/.zshrc
```

Check:

```bash
pnpm -v
```

Expected: `10.28.0`. If it says `command not found`, close the terminal, open a new one and try again.

### C6. Check every tool

Run each line and compare with the expectation.

```bash
git --version
```

```bash
node -v
```

```bash
pnpm -v
```

```bash
docker --version
```

```bash
docker compose version
```

```bash
docker run --rm hello-world
```

```bash
code --version
```

| Command | Expected |
|---|---|
| `git --version` | `git version 2.x.x` |
| `node -v` | `v24.x.x` |
| `pnpm -v` | `10.28.0` |
| `docker --version` | `Docker version 2x.x.x` or newer |
| `docker compose version` | `Docker Compose version v2.x.x` or newer |
| `docker run --rm hello-world` | includes `Hello from Docker!` |
| `code --version` | version, commit, architecture |

### C7. Create the GitHub repository and clone it

1. In the browser open `https://github.com/new`.
2. **Repository name:** `koli-mahadev-matrimony`
3. **Visibility: Private.** (It will hold the platform code.)
4. Tick **Add a README file** (so the repository starts with a `main` branch). Do **not** add a `.gitignore` or licence; the project adds its own in Milestone 1.
5. Click **Create repository**.
6. On the repository page click the green **Code** button → **SSH** tab → copy the address. It looks like `git@github.com:YOUR_GITHUB_USERNAME/koli-mahadev-matrimony.git`.

Back in the Terminal. Keep projects in your home folder (this matters on Windows: **do not** keep the project under `/mnt/c/`, which is much slower).

```bash
mkdir -p ~/projects
```

```bash
cd ~/projects
```

```bash
git clone git@github.com:YOUR_GITHUB_USERNAME/koli-mahadev-matrimony.git
```

```bash
cd koli-mahadev-matrimony
```

```bash
pwd
```

Expected: `/home/YOUR_NAME/projects/koli-mahadev-matrimony` (Mac: `/Users/YOUR_NAME/projects/koli-mahadev-matrimony`).

### C8. Put the planning documents into the repository

You received ten documents from me in this chat. Download each one from its file card and save them together in one folder on your computer. They are:

`product-requirements.md`, `design-audit.md`, `design-system.md`, `architecture.md`, `module-map.md`, `database-model.md`, `api-contracts.md`, `security-privacy.md`, `implementation-roadmap.md`, `decision-log.md` (plus this guide, `vscode-setup-guide.md`). **Use the latest copy of `architecture.md`, `implementation-roadmap.md` and `decision-log.md`**, because I corrected them after first sending.

Create the folder and open it in your file manager so you can drag the files in:

```bash
mkdir -p docs
```

Windows (opens the Ubuntu folder in File Explorer):

```bash
explorer.exe docs
```

Mac (opens Finder):

```bash
open docs
```

Drag the downloaded `.md` files into that window. Then check:

```bash
ls docs
```

Expected: the eleven file names.

Save them to GitHub:

```bash
git status
```

```bash
git add docs
```

```bash
git commit -m "docs: add M0 audit documents"
```

```bash
git push
```

Expected: the last command ends with something like `main -> main`. Refresh the repository page on GitHub: the `docs` folder is there.

### C9. Open the project in VS Code and set it up

1. In the Terminal, inside the project folder:

```bash
code .
```

   **Windows:** the first time, VS Code installs a small helper inside Ubuntu (it says so in a notification). Wait for it. When the window opens, the bottom-left corner shows a green or blue box **WSL: Ubuntu**. If it does not, close the window, go back to the Ubuntu terminal and run `code .` again.
   **Mac:** the project opens directly.

2. If VS Code asks **Do you trust the authors of the files in this folder?**, click **Yes, I trust the authors** (it is your own repository).

3. Open VS Code's built-in terminal with **Ctrl + `** (the key under Esc; Mac: **Ctrl + `** as well). On Windows this terminal is already the Ubuntu one, which is where the next commands must run.

4. **Install the extensions.** Paste this single line into the VS Code terminal and press Enter. It installs the extensions needed for this project (linting, formatting, Tailwind, Prisma, Docker, tests, translations and Mermaid diagrams in the docs):

```bash
for e in dbaeumer.vscode-eslint esbenp.prettier-vscode bradlc.vscode-tailwindcss Prisma.prisma ms-azuretools.vscode-docker EditorConfig.EditorConfig usernamehw.errorlens eamodio.gitlens ms-playwright.playwright vitest.explorer lokalise.i18n-ally bierner.markdown-mermaid mikestead.dotenv; do code --install-extension "$e"; done
```

   Expected: one `successfully installed` line per extension. If one prints "not found", skip it and search its name in the Extensions panel (**Ctrl + Shift + X**) instead.

5. **Optional extras** (nice to have; install any you want):

```bash
for e in streetsidesoftware.code-spell-checker yoavbls.pretty-ts-errors PKief.material-icon-theme rangav.vscode-thunder-client mtxr.sqltools mtxr.sqltools-driver-pg; do code --install-extension "$e"; done
```

   (Spell checker, readable TypeScript errors, file icons, an API request tester, and a PostgreSQL browser.)

6. **Editor settings.** Press **Ctrl + Shift + P** (Mac: **Cmd + Shift + P**), type `Open Remote Settings (JSON)` and pick **Preferences: Open Remote Settings (JSON) [WSL: Ubuntu]**. (On Mac type `Open User Settings (JSON)` and pick **Preferences: Open User Settings (JSON)**.) A file opens that is empty or looks like `{ }`. Put the following **inside the outer curly braces** (if the file already has settings, add a comma after the last one and then paste these lines, without a second pair of braces). Paste it in the editor, **not** in the terminal:

```json
{
  "editor.formatOnSave": true,
  "editor.defaultFormatter": "esbenp.prettier-vscode",
  "editor.codeActionsOnSave": { "source.fixAll.eslint": "explicit" },
  "editor.tabSize": 2,
  "files.eol": "\n",
  "files.trimTrailingWhitespace": true,
  "files.insertFinalNewline": true,
  "files.autoSave": "onFocusChange",
  "files.watcherExclude": {
    "**/node_modules/**": true,
    "**/.next/**": true,
    "**/.turbo/**": true,
    "**/dist/**": true
  },
  "search.exclude": {
    "**/node_modules": true,
    "**/.next": true,
    "**/.turbo": true,
    "**/dist": true,
    "**/pnpm-lock.yaml": true
  },
  "typescript.enablePromptUseWorkspaceTsdk": true,
  "typescript.preferences.importModuleSpecifier": "non-relative",
  "git.autofetch": true,
  "git.confirmSync": false,
  "explorer.fileNesting.enabled": true,
  "[markdown]": { "editor.formatOnSave": false }
}
```

   Save with **Ctrl + S**. (The last line stops Prettier from re-flowing the hand-aligned tables in the planning documents.)

7. **Read the documents with diagrams.** In the Explorer panel open `docs/architecture.md`, then press **Ctrl + Shift + V** (Mac: **Cmd + Shift + V**) to open the Markdown preview. The diagrams render because of the Mermaid extension.

8. Close and reopen VS Code once so every extension loads (**File → Exit**, then run `code .` again in the terminal).

### C10. Let me reach your repository (decision OD-33)

For me to push each milestone straight into your repository instead of sending zip files, Claude needs access to it.

1. In the browser open **claude.ai**, then **Settings** and find **Connectors** (menu names can change slightly). Connect **GitHub** and sign in.
2. When GitHub asks which repositories the **Claude GitHub app** may use, choose **Only select repositories** and pick `koli-mahadev-matrimony`.
3. Send me a message: `OD-33: GitHub repo YOUR_GITHUB_USERNAME/koli-mahadev-matrimony`.

I checked just now: this chat has **no GitHub account linked yet**, and until it is linked I can read only public repositories and cannot push to private ones. If you would rather not connect GitHub, tell me and I will deliver each milestone as a zip file instead.

### C11. Final checklist

Tick each one:

- [ ] `code .` opens the project and the bottom-left shows `WSL: Ubuntu` (Windows).
- [ ] `node -v` shows `v24.x.x`, `pnpm -v` shows `10.28.0`.
- [ ] `docker run --rm hello-world` prints `Hello from Docker!`.
- [ ] `ssh -T git@github.com` says you authenticated.
- [ ] The `docs` folder is visible on GitHub in your private repository.
- [ ] The Markdown preview of `docs/architecture.md` shows diagrams.

Then send me the text output of these commands (copy from the terminal), so I can confirm the setup without guessing:

```bash
git --version && node -v && pnpm -v && docker --version && docker compose version
```

---

## Part D — Daily use and what comes next

### D1. Daily start-of-work commands

```bash
cd ~/projects/koli-mahadev-matrimony
```

```bash
git pull
```

```bash
code .
```

### D2. Save your work to GitHub

```bash
git status
```

```bash
git add .
```

```bash
git commit -m "describe what you changed"
```

```bash
git push
```

### D3. What happens at Milestone 1

When you approve the audit and answer the first decisions, I build the monorepo, the web and API shells, the database setup and CI. The M1 `README` will then give you, in order, the exact commands to:

1. install the packages,
2. create your local settings file,
3. start the Docker containers (database, Redis, storage, mail inbox),
4. prepare the database,
5. run the tests,
6. start the web app and API, with the address to open.

I will list real commands only after I have run them.

---

## Troubleshooting

| Problem | What to do |
|---|---|
| `wsl --install` shows help text | WSL is already installed. Run `wsl --list --online`, then `wsl --install -d Ubuntu` |
| WSL install stuck at `0.0%` | `wsl --install --web-download -d Ubuntu` |
| An error that mentions **virtualization** when starting Ubuntu or Docker | Turn virtualization on in the BIOS/UEFI (A1, step 3), then restart |
| Prompt shows `PS C:\...>` instead of `name@computer` | You are in PowerShell. Open the **Ubuntu** app for Part C commands |
| `code: command not found` in Ubuntu | Install VS Code on **Windows** (not inside Ubuntu) with **Add to PATH** ticked (A2), then close and reopen the Ubuntu terminal |
| `code .` opens VS Code but there is no `WSL: Ubuntu` box | Close VS Code, run `code .` again from the Ubuntu terminal. Check the WSL extension (A7) |
| Docker Desktop will not install on Windows Home | Use A6 **Option 2** (Docker Engine inside Ubuntu) |
| `permission denied while trying to connect to the Docker daemon socket` | `sudo usermod -aG docker $USER`, then in PowerShell `wsl --shutdown`, reopen Ubuntu |
| `Cannot connect to the Docker daemon` | Option 1: start Docker Desktop and wait until it is running. Option 2: `sudo systemctl start docker` |
| `fnm: command not found` or `pnpm: command not found` | Close the terminal and open a new one; or run `source ~/.bashrc` (Mac: `source ~/.zshrc`) |
| `Permission denied (publickey)` from GitHub | The key is not loaded or not added to GitHub. Run `eval "$(ssh-agent -s)"` and `ssh-add ~/.ssh/id_ed25519`, then `ssh -T git@github.com`. Re-check C3 step 5 |
| Dev servers or file saving feel very slow (Windows) | Run `pwd`. If the path starts with `/mnt/c/`, move the project to `~/projects` (C7) |
| `Port is already allocated` or `address already in use` (later, at M1) | Another program uses that port, often a PostgreSQL installed directly on Windows. Stop it, or tell me the port and I will change the project's mapping |
| Pasted multi-line text behaves strangely in the terminal | Paste one command at a time. Paste file contents (such as the settings JSON) into the VS Code **editor**, not the terminal |
| The `sed -i` command in C4 printed an error | Run `grep -n fnm ~/.bashrc`, copy the output to me. Auto-switching is optional; `fnm use` works without it |

---

## Sources

Checked on 2026-12-07 against these official pages:

- [Install WSL — Microsoft Learn](https://learn.microsoft.com/en-us/windows/wsl/install)
- [systemd in WSL — Microsoft Learn](https://learn.microsoft.com/en-us/windows/wsl/systemd)
- [Developing in WSL — VS Code](https://code.visualstudio.com/docs/remote/wsl)
- [Install Docker Desktop on Windows — Docker Docs](https://docs.docker.com/desktop/setup/install/windows-install/)
- [Install Docker Engine on Ubuntu — Docker Docs](https://docs.docker.com/engine/install/ubuntu/)
- [Homebrew cask: docker-desktop](https://formulae.brew.sh/cask/docker-desktop)
- [fnm — Fast Node Manager](https://github.com/Schniz/fnm)
- [pnpm installation](https://pnpm.io/installation)
- [Node.js releases and end-of-life dates — endoflife.date](https://endoflife.date/nodejs)

Not confirmed from an official page: the exact menu labels in claude.ai Settings, the `winget` package name for VS Code (widely used, not on the pages above), and whether every optional extension id still exists on the Marketplace.
