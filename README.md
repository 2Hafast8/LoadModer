# LoadModer Official Website (`gh-pages`)

The **`gh-pages`** branch is an *orphan branch* dedicated exclusively to the official **LoadModer** landing page, automatically published via **GitHub Pages**.

---

## 1. Branch & Website Overview

### LoadModer 4-Branch Repository Map

| Branch | Role | URL / Trigger | Notes |
| :--- | :--- | :--- | :--- |
| **`gh-pages`** *(this branch)* | Official static website for LoadModer (`v2.14.1`) | `https://loadmoder.crft.my.id` | *Orphan branch*, isolated from application source code |
| **`main`** | Stable Desktop & CLI releases | Tag `v*` → `release.yml` | End-user English `README.md` & download links |
| **`dev`** | Feature integration, bug fixes, and automated tests | Push/PR → `ci.yml` | Developer English `README.md` & architecture reference |
| **`mc-mod`** | **LoadModer Companion Mod** Java sources (10 targets) | Tag `mod-v*` → `build-mod.yml` | Maintained in a separate `git worktree` |

### Live Website Summary
- **Primary Custom Domain:** `https://loadmoder.crft.my.id/`
- **GitHub Pages Fallback URL:** `https://2hafast8.github.io/LoadModer/`
- **Displayed Release:** LoadModer **`v2.14.1`** & Companion Mod **`v2.0.1`** (10 targets covering MC `1.20.1`–`26.4.1`, `440` passing tests)
- **Stack:** Pure static HTML5 + CSS3 + Vanilla JS with zero bundler (`.nojekyll` enabled so GitHub Pages serves every asset directly).
- **License:** **`GPL-3.0-or-later`** — original creator **`Hafast2008` (Hafiz Noval Rianto / `@2Hafast8`)**.

### Directory Structure
```text
gh-pages/
├── index.html          # Main landing page (Hero, Interactive Demo, Features, Launchers, Install, FAQ)
├── styles.css          # Obsidian/Emerald/Frost design tokens, responsive layout & animations
├── app.js              # Desktop/CLI/Bisect/DAG simulators, scrollspy, spotlight, lightbox & FAQ
├── CNAME               # Custom domain configuration (loadmoder.crft.my.id)
├── .nojekyll           # Disables GitHub Pages Jekyll processing
├── README.md           # Branch documentation & customization guide (English)
└── assets/
    ├── icon.png & favicon*   # LoadModer logos & app icons
    ├── site.webmanifest      # Web app manifest
    ├── mc/                   # Procedural pixel SVG textures (deepslate-moss, deepslate-ore, obsidian)
    ├── icons/                # 18 16x16 SVG icons (Obsidian, Emerald & Frost Cyan palette)
    └── media/                # Real app screenshots (app-desktop, app-overlay, app-cli) & backdrops
```

---

## 2. Customizing GitHub Pages & Domain

### A. Changing or Removing the Custom Domain (`CNAME`)
The site currently points to `loadmoder.crft.my.id` through the `CNAME` file.

#### 1. Switching to a New Domain
1. Replace the contents of **`CNAME`** at the root of this branch with your new domain (one line only, no `https://` or trailing `/`), for example:
   ```text
   loadmoder.example.com
   ```
2. Configure DNS records at your domain registrar:
   - **Apex Domain** (`example.com`): add four **`A`** records:
     - `185.199.108.153`
     - `185.199.109.153`
     - `185.199.110.153`
     - `185.199.111.153`
   - **Subdomain** (`www.example.com` or `loadmoder.example.com`): add a **`CNAME`** record pointing to `2hafast8.github.io`.
3. Open **Settings → Pages** in the GitHub repository:
   - Set **Source** to branch **`gh-pages`** and folder **`/ (root)`**.
   - Wait for DNS propagation and TLS certificate issuance, then enable **Enforce HTTPS**.

#### 2. Reverting to the Default GitHub Pages URL (`github.io`)
1. Delete the `CNAME` file from the `gh-pages` branch.
2. Clear the *Custom domain* field in **Settings → Pages** and save.
3. The site becomes available again at **`https://2hafast8.github.io/LoadModer/`**.

---

### B. Updating Content, Release Links, Theme & Assets

| What to Change | Target File | Quick Guide |
| :--- | :--- | :--- |
| **Version, copy & `.exe` download links** | `index.html` | Update `v2.14.1`, `releases/download/...` URLs, test count (`440`), and compatibility tables |
| **Color palette & fonts** | `styles.css` | Adjust CSS variables inside `:root` (`--color-paper*`, `--em-*`, `--frost`, font families) |
| **Background & showcase images** | `assets/media/` | Replace `hero-bg.jpg`, `photo-band.jpg`, or `app-*.png` keeping the same filenames |
| **Pixel icons & divider strips** | `assets/icons/`, `assets/mc/` | Replace `.svg` assets preserving `viewBox` (`16x16` icons, `32x14` / `32x32` textures) |
| **Copy text, FAQ & interactive demos** | `app.js` | Update `"Copied!"` toast wording, count-up duration, or `IntersectionObserver` thresholds |

> **Important:** Keep **`.nojekyll`** at the branch root and use relative asset paths (`assets/...`) so the site renders properly on both the custom domain and `2hafast8.github.io/LoadModer/`.

---

### C. Safe Editing Workflow with `git worktree` (Recommended)

Use `git worktree` so website updates never interfere with your `dev` or `main` working tree:

```bash
# 1. Create a temporary worktree for gh-pages
git worktree add ../LoadModer-ghpages gh-pages
cd ../LoadModer-ghpages

# 2. Preview locally before pushing
npx serve .
# or with Python 3:
python -m http.server 8080

# 3. Commit and deploy to GitHub Pages
git add -A
git commit -m "docs(website): update content"
git push origin gh-pages

# 4. Remove the temporary worktree
cd ../LoadModer
git worktree remove ../LoadModer-ghpages
```

Changes typically go live at `https://loadmoder.crft.my.id/` within 1–2 minutes after `git push origin gh-pages`.
