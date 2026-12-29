# CSG Studio — Accessible 3D Editor

CSG Studio is a web-based 3D design and print preparation project. The current editor lets you change the dimensions of a box, inspect it in a Three.js viewport, and hear descriptions of the model and camera through a screen reader. Additional shapes, CSG operations, AI-assisted design, slicing, and G-code export are planned. See [the project brief](PROJECT_BRIEF.md) for the full scope.

The English interface is built with React, TypeScript, Vite, and Tailwind CSS. The home page introduces the workflow, accessibility features, and proposed companion app with a static SVG illustration. The editor uses a light layout with a dark green viewport and lime accents. On wide screens, **Models**, **3D viewport**, and **Properties** appear side by side. On smaller screens, the panels stack vertically.

The project uses Vite 7 and version 5 of the Vite React plugin because the development machine's Windows policy blocked the Vite 8 build tool.

## Local development

### MySQL for accounts

The Express signup endpoint stores accounts in MySQL 8.4. To start a local database with Docker Desktop (Linux containers), open PowerShell in the project root:

```powershell
cd backend
Copy-Item .env.example .env
```

On first setup, open `.env` and set `MYSQL_PASSWORD` to a private password for the application database user. Keep this file on your own machine. From the same directory run:

```powershell
docker compose up -d --wait db
New-Item -ItemType Directory -Force data
docker compose cp db:/var/lib/mysql/ca.pem data/mysql-ca.pem
npm.cmd ci
npm.cmd run dev
```

Docker exposes MySQL on `127.0.0.1:3307` and keeps accounts in the `accounts` volume. On first start with an empty volume, MySQL creates the database and application user and runs `sql/001-users.sql`. The backend uses the local CA certificate from that volume to verify the encrypted connection. Copy the certificate again if you replace the volume. For subsequent runs, start Docker Desktop, then run `docker compose up -d --wait db` and `npm.cmd run dev` from `backend`. Restart Express after changing its environment settings.

For an existing MySQL server, create the database and application user using your administrator account, run `backend/sql/001-users.sql` in the chosen database, grant the application user SELECT and INSERT on its users table, and set the matching `MYSQL_*` values in `backend/.env`.

If your existing users table predates account names, run `backend/sql/upgrade-users-add-names.sql` once in that database. Existing accounts keep their data and can have empty name columns until their owners supply names. New installations already include the columns.

### Google sign-in and password recovery

Run `npm.cmd ci` in `backend` after pulling the new dependencies. On existing Docker volumes run `npm.cmd run db:google` once with the database running. New volumes run `sql/003-google.sql` during initialization. On a separately managed server, run that migration once as administrator and grant the application user UPDATE on `users.password_hash`.

Set these optional values in `backend/.env` and restart the backend. Keep credentials out of the frontend and version control.

- For Google, [create a Web application client](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid). Add `http://localhost` and `http://localhost:5173` to Authorized JavaScript origins, using your actual Vite port. Set `GOOGLE_CLIENT_ID` to the client ID. Both account screens use the same Google button. A matching password account stays separate and must use its original sign-in method.
- For reset emails, set `SMTP_HOST`, `SMTP_PORT` (587 with STARTTLS or 465 with implicit TLS), `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` using your provider's verified sender. Choose **Forgot password?** on the sign-in page. Six-digit codes expire after ten minutes or five failed attempts. Wait one minute before requesting a replacement. Resetting a password signs out all sessions for that account. Codes and sessions live in one backend process and expire on restart.
- Run `npm.cmd run test:auth` in `backend` with MySQL available and permission to create temporary tables. This uses a temporary users table and simulated Google and mail providers. To test live delivery, use a password account whose inbox you control.

### Saving a design

New Docker volumes also run `sql/002-designs.sql`. For an existing volume, start the database and run `npm.cmd run db:designs` from `backend` once. The command keeps existing rows. For a separately managed MySQL server, have the administrator run the SQL and grant the application user SELECT, INSERT and UPDATE on `designs`.

Sign in, enter a design name in the editor, then select **Save design**. Subsequent saves in the same workspace update that account’s copy. The database stores the name and a versioned list of confirmed editor commands. Opening saved designs from the interface is a future step.

Send a JSON body with `firstName`, `lastName`, `email`, and `password` (15–128 characters) to `POST /api/auth/signup`. Both names are required and accept up to 100 characters each. Expect 201 for a new account, 409 for a duplicate email, and 400 for invalid input. A 503 means the backend could not store the account. Check the MySQL service, credentials and table. The existing health endpoint checks Express itself.

### Frontend

Run these commands in PowerShell from the project root:

```powershell
npm.cmd install
npm.cmd run dev
```

Open the URL printed in the terminal and choose **Open editor**. Use **The workspace**, **How it works**, and **Accessibility** on the home page to jump to those sections.

To try the development-only **Check backend connection** button in Design chat, start the Express backend in a second terminal from the project root. The backend requires Node.js 24 or later.

```powershell
cd backend
npm.cmd ci
npm.cmd run dev
```

The browser requests `/api/health` through Vite, which forwards the request to Express. You can also [open the health endpoint directly](http://127.0.0.1:3000/api/health). A successful response is `{"status":"ok"}`.

## Using the editor

### Box dimensions and selection

**Box 01** starts selected, with a width of 50 mm, a height of 30 mm, and a depth of 20 mm. Change the width to 80 to see the proportions change. **Model description** should read:

> Box 01 is a rectangular box. Width: 80 millimeters. Height: 30 millimeters. Depth: 20 millimeters.

Activate **Box 01** to toggle selection. Deselecting the box disables its property fields and preserves its dimensions and preview. Keyboard users can focus the button with Tab and activate it with Enter or Space.

Each dimension must be a positive number. Clearing a field or entering zero or a negative value replaces the preview with guidance and disables **Print preparation**. Correcting all invalid fields restores both. Dimensions persist when you visit the home page and reopen the editor. Reloading the page restores the defaults.

### Camera controls

Drag to orbit and scroll to zoom. On a touchscreen, drag with one finger to orbit and pinch with two fingers to zoom. The rotation and zoom buttons also work with Tab and Enter or Space. Each rotation button moves the camera by 15 degrees. **Reset view** restores the default angle and fits the whole box in the viewport.

**Last camera interaction** reports the horizontal angle, elevation, and distance from the center of the box. The horizontal reference angles are 0° for front, 90° for right, 180° for back, and 270° for left. Elevation describes whether the view is above, below, or level with the center. The description updates after a 300 ms pause to group rapid inputs. An interaction that leaves the displayed values unchanged, such as reaching a zoom limit, may produce no new announcement.

Changing dimensions or resizing the window refits the camera while preserving the viewing angle. Zooming changes the camera distance and leaves the box dimensions intact. If WebGL is unavailable, a message appears, camera controls are disabled, and the dimension fields remain available.

### Design chat

In development, select **Box 01** and send **Set box width to 80 mm**. Express returns a structured width command, and the editor updates the same width state used by the Properties field. Positive decimals are supported. For an invalid width such as zero, the conversation shows a correction hint and the box keeps its previous dimensions.

With both development servers running, send **Describe my box**. Express recognizes this phrase (ignoring letter case and surrounding spaces) and adds `"action": "describeBox"` to its acknowledgment. The editor includes its model description from the time of submission in the conversation. If a dimension is invalid, the reply explains what to correct. Try changing the width and asking again to compare the two replies. This command uses a fixed rule.

During local development, start both servers. **Send request** posts a JSON object with a `message` field to `/api/chat` through the Vite proxy. Express checks for nonblank text and returns `{"status":"received"}`. The editor adds the message to the conversation after confirmation and keeps the draft if delivery fails. The standalone production frontend uses the local conversation preview.

Type a message and choose **Send request** to add it to the local conversation. The field clears and regains focus. Enter inserts a new line. To send with the keyboard, Tab to the button and press Enter or Space. Empty messages and whitespace-only messages cannot be sent. Leaving the editor or reloading the page clears the conversation. AI replies and commands that modify the model are planned.

### Print preparation

Change the width to 80 mm and open **Print preparation** to check that the preview and dimension summary use the same model. **Layer height** must be greater than zero. **Infill density** accepts values from 0% through 100%, inclusive. The defaults of 0.2 mm and 20% are example values for the interface. Printer profiles, slicing, layer preview, and G-code export are planned. Disabled controls explain their availability.

Try clearing a field, setting layer height to zero, or entering 101 for infill. Then try 0% infill, which is valid. Change the settings, choose **Back to editor**, and reopen print preparation to check that the settings persist until the page is reloaded.

## Running the production frontend with Docker

On Windows, start [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) with Linux containers enabled. Once the engine is ready, open a new terminal and check:

```powershell
docker --version
docker info
```

Build the image and run the container from the project root:

```powershell
docker build -t csg-studio .
docker run --rm --name csg-studio -p 127.0.0.1:8080:80 csg-studio
```

Open [the local site](http://localhost:8080), edit the box dimensions, and open print preparation. Port 8080 on your machine maps to port 80 in the container. The terminal displays Nginx logs. To stop the container, use a second terminal:

```powershell
docker stop csg-studio
```

The `--rm` option removes the stopped container and keeps the image for reuse. If the container name is already in use, run `docker ps -a` to find it.

The Dockerfile uses two stages. Node 24 installs dependencies with `npm ci` and runs `npm run build`. Nginx serves the resulting `dist` files, and Three.js renders the model in the user's browser. Copying the package manifests before the source lets Docker reuse the dependency layer after source-only changes. The `.dockerignore` file excludes local dependencies, build output, Git metadata, and local configuration from the build context.

After changing the source, stop the container and repeat the build and run commands. For live updates during development, use `npm.cmd run dev`. Building and running the Docker image still needs verification on a machine with Docker available.

## Production build

From the project root, run:

```powershell
npm.cmd run build
```

This checks the frontend with TypeScript and writes the production site to `dist`.

## Screen reader testing

The editor uses semantic HTML, labeled fields, keyboard controls, and ARIA status messages. The user's screen reader provides speech. **Model description** derives its text from the current dimensions. Its `role="status"` and `aria-atomic="true"` allow the complete updated description to be announced while focus stays in the field.

1. Start NVDA on Windows, open the site in a browser, and enter the editor. Use Tab and Shift+Tab to check the names, focus indicators, and operation of buttons and fields. Narrow the browser window to check the stacked layout.
2. Change the width from 50 to 80. Listen for the new dimensions and check whether announcements repeat or interrupt typing.
3. Clear the width, then try zero and a negative value. Check the inline error and return to the field with Shift+Tab to hear its description. Invalid fields use `aria-invalid` and reference their messages with `aria-describedby`. The model status lists the invalid dimensions and how to correct them. Try two errors at once and correct each with a positive value such as 0.5 or 80. Validation runs as you type, so a required-field message may appear briefly while replacing a value.
4. Toggle **Box 01**, send a local chat message, and return home. Listen for the selection state, the addition to the chat log, and the new page heading. Focus moves to the heading when you change pages.
5. Activate **Rotate left**, **Zoom in**, and **Reset view** with the keyboard. Listen for the angle and distance while focus stays on the button. Try several rapid presses, then drag or scroll. The announcement should describe the last interaction. Automatic refitting after dimension or window-size changes should preserve the last interaction description. Repeat in print preparation, which uses the same viewport.
6. Use **Jump to** to reach **Properties**. Enter moves focus to the heading, then Tab reaches **Width** when the box is selected. Disabled fields are skipped when the box is deselected. Try **Design chat** to reach the **Start with your idea.** heading and then the message field. Check **Models** and **3D viewport** similarly. Target headings use `tabIndex={-1}` so they can receive focus through a link without adding extra Tab stops.

Manual NVDA checks have confirmed dimension updates, field errors, camera feedback, and section navigation on the development machine. A full keyboard and screen reader walkthrough across all three pages is still pending. Build and lint checks cover code quality. Screen reader behavior requires testing in a browser. [Download NVDA](https://www.nvaccess.org/download/) or consult the [NVDA User Guide](https://download.nvaccess.org/documentation/userGuide.html).

## Main files

Full pages live in `src/pages` and shared interface components in `src/components`. A future shared header, content area, and footer could live in `src/layouts`.

| File | Purpose |
| --- | --- |
| `index.html` | Sets the document language, page title, and application entry point. |
| `src/main.tsx` | Mounts the React application into the HTML root element. |
| `src/App.tsx` | Selects the page, manages shared dimension and print-setting state, and moves focus on navigation. |
| `src/pages/HomePage.tsx` | Defines the home page sections, links, and layout. |
| `src/pages/EditorPage.tsx` | Displays the model list, viewport, and property fields. Tracks box selection and receives dimensions and change handlers from App. |
| `src/pages/PrintPreparationPage.tsx` | Reuses the viewport, displays dimensions, and validates print settings received from App. |
| `src/components/BoxViewport.tsx` | Renders the Three.js scene, updates box dimensions, manages OrbitControls and keyboard controls, and releases rendering resources when the viewport closes. |
| `src/components/ModelPreview.tsx` | Draws the static SVG illustration on the home page. |
| `src/components/DesignChat.tsx` | Manages the draft and local message history, announces new messages, and restores focus after sending. |
| `src/index.css` | Defines global styles. Components apply Tailwind utilities through `className`. |
| `src/App.css` | Preserves earlier styles for reference. |
| `backend/src/server.ts` | Starts the local Express server and handles the health check. |
