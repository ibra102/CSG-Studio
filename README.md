# CSG Studio — Accessible 3D Editor

CSG Studio is a web-based 3D design and print preparation project. Create and transform solid primitives, combine them with Boolean operations, and inspect the results in a Three.js viewport. The editor provides keyboard and screen reader access to model and camera information. AI-assisted design, slicing, and G-code export are planned. See [the project brief](PROJECT_BRIEF.md) for the full scope.

The English interface is built with React, TypeScript, Vite, and Tailwind CSS. The home page introduces the workflow, accessibility features, and proposed companion app with a static SVG illustration. The editor uses a light layout with a dark green viewport and lime accents. On wide screens, **Models**, **3D viewport**, and **Properties** appear side by side. On smaller screens, the panels stack vertically.

The project uses Vite 7 and version 5 of the Vite React plugin because the development machine's Windows policy blocked the Vite 8 build tool.

## Run the complete application

Install Docker Engine with the Compose plugin on Linux, or start Docker Desktop in Linux container mode on Windows. Run these commands from a terminal.

```sh
git clone https://github.com/ibra102/CSG-Studio.git
cd CSG-Studio
docker compose up
```

Once the services are healthy, Compose prints the ready banner with the URL. The default is [http://localhost:8080](http://localhost:8080). On the first run, Docker downloads the base images and builds the app. MySQL creates the schema and account database user automatically. The Docker workflow requires only Docker Engine and Compose. It uses regular Docker bridge networking and the frontend binds to the host loopback address.

| Command | Purpose |
| --- | --- |
| `docker compose up -d` | Start in the background |
| `docker compose up --build` | Rebuild and start after changing source or Docker files |
| `docker compose ps` | Show the state and health of the services |
| `docker compose logs -f` | Follow logs from all services |
| `docker compose down` | Stop and remove the containers and project network while retaining the named volumes |

### How the containers connect

Nginx serves the Vite production build on `127.0.0.1:8080` and forwards same-origin `/api` requests to Express at `backend:3000` on the Compose network. Express runs compiled TypeScript under Node.js 24 and connects to MySQL 8.4 at `db:3306`. The browser uses relative API URLs, and Express and MySQL have no published ports in the default stack.

MySQL becomes healthy after its application user can connect over verified TLS. Express then starts and becomes healthy after it can query the accounts schema. Nginx waits for Express and checks that it can serve the built site. Use [the API health endpoint](http://localhost:8080/api/health) to check Express through Nginx and [the readiness endpoint](http://localhost:8080/api/ready) to check the database connection and schema.

Each MySQL startup generates a local CA and a server certificate for `db` and `localhost`. MySQL publishes only the CA certificate to a named volume, which the backend mounts read-only. The backend verifies the CA chain and the `db` hostname and reloads the CA if it changes. This works with both fresh and existing MySQL data volumes.

### Optional configuration

Compose uses local demonstration defaults when the root `.env` is absent. To override them, copy [the root environment example](.env.example) to `.env` or supply the variables in your shell.

| Variable | Default and purpose |
| --- | --- |
| `CSG_HTTP_PORT` | `8080` on `127.0.0.1` |
| `MYSQL_DATABASE` | `csg_studio`, the account database |
| `MYSQL_USER` | `csg_app`, the database user shared by MySQL and Express |
| `MYSQL_PASSWORD` | `csg-studio-local-demo`, a public default for loopback-only demonstrations |
| `MYSQL_ROOT_PASSWORD` | Empty by default. MySQL generates an administrator password at initialization and prints it in the initial database logs. Set a private value before first startup if you need a known password. |

Before exposing the application through any public reverse proxy, configure a private MySQL password and serve the application over HTTPS. The backend issues secure session cookies in production. Use `http://localhost:8080` for the local demo.

The `accounts` volume stores account records independently of the containers and images. Accounts survive `docker compose down` and subsequent starts. Sessions are stored in Express memory and expire on a backend restart. `docker compose down -v` deletes Compose-managed volumes, including the account database. Use `docker compose down` for everyday shutdowns.

MySQL uses its initialization settings on a new volume. With an existing volume, keep the original database name, user and password. To change credentials on an existing database, update the MySQL account with an administrator before applying matching settings to Compose.

### Migrate an existing backend-only database

Use the [legacy volume override](compose.legacy.yaml) to attach the previous volume as an external volume. The original Compose project usually named it `backend_accounts`. The override preserves the volume as external even if someone runs `down -v`. The steps below assume the old container is named `backend-db-1` and the database is `csg_studio`. Substitute the actual container and database names if you changed them.

1. Find the old MySQL container and check the attached volume.

   ```sh
   docker ps -a --filter label=com.docker.compose.service=db
   docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/mysql"}}{{.Name}}{{end}}{{end}}' backend-db-1
   ```

2. While the old database is running, make an administrator backup. Keep the resulting SQL file outside the repository and protect it as account data.

   ```sh
   docker exec -it backend-db-1 mysqldump -uroot -p --single-transaction --databases csg_studio --result-file=/tmp/csg-studio-backup.sql
   docker cp backend-db-1:/tmp/csg-studio-backup.sql ../csg-studio-backup.sql
   docker exec -it backend-db-1 mysql -uroot -p -e "SHOW COLUMNS FROM users" csg_studio
   ```

   If both `first_name` and `last_name` are missing, apply the existing migration once. It adds nullable columns for older accounts. If both are present, the schema is ready. If only one exists, reconcile that partial schema with your database administrator first.

   ```sh
   docker cp backend/sql/upgrade-users-add-names.sql backend-db-1:/tmp/upgrade-users-add-names.sql
   docker exec -it backend-db-1 mysql -uroot -p -e "SOURCE /tmp/upgrade-users-add-names.sql" csg_studio
   ```

3. Set `MYSQL_DATABASE`, `MYSQL_USER`, and `MYSQL_PASSWORD` in the root `.env` to the old database settings from `backend/.env`. Set `MYSQL_LEGACY_VOLUME` if the existing volume has a different name. Stop the old database before starting the new project so only one MySQL server accesses the volume.

   ```sh
   docker stop backend-db-1
   docker compose -f compose.yaml -f compose.legacy.yaml up -d --wait
   ```

4. Sign in with an existing account. Continue using both `-f` arguments for later starts, rebuilds, and shutdowns. If you already ran the new stack with its default volume, it remains separate. This procedure attaches the old database without merging account records.

### Native development with hot reload

Use Node.js 24 and npm for this workflow. Start with the default Compose stack stopped. Copy [the backend environment example](backend/.env.example) to `backend/.env` if you do not already have one. Set `MYSQL_PASSWORD` to match the database you will use. For an existing `backend/.env`, use `MYSQL_HOST=localhost` and `MYSQL_SSL_VERIFY_IDENTITY=true` with the Compose-managed database. The environment example points to `data/mysql-ca.pem`.

From the repository root, create `backend/data` so your user owns the directory. On PowerShell, use `New-Item -ItemType Directory -Force backend/data` for that step. The native override publishes MySQL to `127.0.0.1:3307` and writes the public CA to `backend/data/mysql-ca.pem` for native Express.

```sh
mkdir -p backend/data
docker compose --env-file backend/.env -f compose.yaml -f backend/compose.native.yaml up -d --wait db
```

Start Vite from the root in a second terminal.

```sh
npm ci
npm run dev
```

Start Express from the root in a third terminal.

```sh
cd backend
npm ci
npm run dev
```

Open the URL printed by Vite. Vite proxies `/api` to native Express at `127.0.0.1:3000`. If you adopted a legacy volume, include `-f compose.legacy.yaml` in the database command and keep the same database environment values. For a custom legacy volume name, also set `MYSQL_LEGACY_VOLUME` in `backend/.env` or your shell. To stop the native database, use the same Compose flags with `down`. On PowerShell hosts that block npm scripts, use `npm.cmd` in place of `npm`.

### Troubleshooting

- If Docker cannot connect to its engine, start Docker Engine on Linux or Docker Desktop on Windows. The first build needs access to the base image registries and npm.
- If port 8080 is in use, set `CSG_HTTP_PORT` to a free port in the root `.env` and use that port in your browser.
- If the app does not start, check `docker compose ps` and `docker compose logs db backend`. An unhealthy database can indicate that the configured account credentials differ from those in an existing volume. If MySQL is healthy but the backend is not, verify the `users` schema and use the legacy migration procedure if needed.
- If an account appears missing after upgrading, confirm you are using the intended volume and Compose project before changing database settings.
- If the site opens but Design Chat or accounts fail, check `/api/health` and `/api/ready` through Nginx. Express returns 409 for duplicate registrations, 400 for invalid signup input, and 503 when the account database is unavailable.

## Using the editor

### Models and geometry

Choose **Open editor** and use **Add primitive** to create a box, cube, pyramid, cylinder, sphere, or cone. The **Models** panel lists the geometry and marks selected operands as **A** and **B**. Use **Properties** to translate, rotate, or scale the selected model. Choose **Overlapping cubes** under **Demonstrations** to see union, intersection, and difference. To run a Boolean operation on your own models, select both and choose an operation. The editor selects the result and hides the source operands. **Undo** restores the previous scene.

### Camera controls

Drag to orbit and scroll to zoom. On a touchscreen, drag with one finger to orbit and pinch with two fingers to zoom. The rotation and zoom buttons also work with Tab and Enter or Space. Each rotation button moves the camera by 15 degrees. **Reset view** restores the default angle and fits the visible models in the viewport.

**Last camera interaction** reports the horizontal angle, elevation, and distance. The horizontal reference angles are 0° for front, 90° for right, 180° for back, and 270° for left. The description updates after a 300 ms pause to group rapid inputs. Geometry changes and window resizing refit the camera. When WebGL is unavailable, the editor reports that the preview is unavailable and keeps the other controls accessible.

### Design chat

Select a single box or cube and send **Describe my box** to get its current bounding-box dimensions. Send **Set box width to 80 mm** to scale it along X. Positive decimals are supported. Invalid widths produce a correction hint.

**Send request** posts to `/api/chat`. The editor adds the message to the conversation after Express acknowledges it and keeps the draft if delivery fails. Enter inserts a new line. To send with the keyboard, Tab to the button and press Enter or Space. Leaving the editor or reloading the page clears the conversation.

### Print preparation

With a visible model, open **Print preparation** to preview the geometry and try the draft settings. **Layer height** must be greater than zero. **Infill density** accepts values from 0% through 100%. The defaults are 0.2 mm and 20%. Printer profiles, slicing, layer preview, and G-code export are planned.

## Build and test locally

Run `npm ci` from the repository root, then `npm run build`, `npm run lint`, or `npm test`. The production build writes the site to `dist`. The standalone build uses the local chat preview by default. Compose enables the chat API in its frontend build. Run `npm ci` and `npm run build` from `backend` to compile Express separately.

## Screen reader testing

The editor uses semantic HTML, labeled fields, keyboard controls, and ARIA status messages. The user's screen reader provides speech. Camera feedback uses `role="status"` and `aria-atomic="true"` so a screen reader can announce the full update while focus stays on the control.

1. Start NVDA on Windows, open the site in a browser, and enter the editor. Use Tab and Shift+Tab to check the names, focus indicators, and operation of buttons and fields. Narrow the browser window to check the stacked layout.
2. Create a cuboid, then send **Describe my box** in Design Chat. Listen for the dimensions in the chat log.
3. Open **Print preparation**, clear the layer height, then try zero and a positive value. Check that the validation messages are announced and that the settings summary updates after correction.
4. Toggle the cuboid selection, send a chat message, and return home. Listen for the selection state, the addition to the chat log, and the new page heading. Focus moves to the heading when you change pages.
5. Activate **Rotate left**, **Zoom in**, and **Reset view** with the keyboard. Listen for the angle and distance while focus stays on the button. Try several rapid presses, then drag or scroll. The announcement should describe the last interaction. Automatic refitting after dimension or window-size changes should preserve the last interaction description. Repeat in print preparation, which uses the same viewport.
6. Use **Workspace sections** to reach **Properties**. Enter moves focus to the heading, then Tab reaches the model controls when a model is selected. Try **Design chat** to reach the **Start with your idea.** heading and then the message field. Check **Models** and **3D viewport** similarly. Target headings use `tabIndex={-1}` so they can receive focus through a link without adding extra Tab stops.

Manual NVDA checks have confirmed dimension updates, field errors, camera feedback, and section navigation on the development machine. A full keyboard and screen reader walkthrough across all three pages is still pending. Build and lint checks cover code quality. Screen reader behavior requires testing in a browser. [Download NVDA](https://www.nvaccess.org/download/) or consult the [NVDA User Guide](https://download.nvaccess.org/documentation/userGuide.html).

## Main files

Full pages live in `src/pages` and shared interface components in `src/components`. A future shared header, content area, and footer could live in `src/layouts`.

| File | Purpose |
| --- | --- |
| `index.html` | Sets the document language, page title, and application entry point. |
| `src/main.tsx` | Mounts the React application into the HTML root element. |
| `src/App.tsx` | Selects the page, manages account and print-setting state, and moves focus on navigation. |
| `src/pages/HomePage.tsx` | Defines the home page sections, links, and layout. |
| `src/pages/EditorPage.tsx` | Displays the scene, model properties, Boolean tools, and design chat. |
| `src/pages/PrintPreparationPage.tsx` | Reuses the scene viewport and validates draft print settings. |
| `src/components/SceneViewport.tsx` | Renders the CAD scene with Three.js and manages camera controls and rendering resources. |
| `src/components/ModelPreview.tsx` | Draws the static SVG illustration on the home page. |
| `src/components/DesignChat.tsx` | Manages the draft and local message history, announces new messages, and restores focus after sending. |
| `src/index.css` | Defines global styles. Components apply Tailwind utilities through `className`. |
| `src/App.css` | Preserves earlier styles for reference. |
| `backend/src/server.ts` | Starts the Express API and serves the health and readiness checks. |
