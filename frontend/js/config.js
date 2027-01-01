/* CALLINOID Frontend API Configuration
 * - When running locally (127.0.0.1 / localhost), leave empty string "" (same origin).
 * - When hosted on GitHub Pages, set this to your deployed Render backend URL (no trailing slash),
 *   e.g.: "https://callinoid-backend.onrender.com"
 */
(function () {
  const host = window.location.hostname;
  const isLocal = host === "127.0.0.1" || host === "localhost" || host.indexOf("192.168.") === 0 || host.indexOf("10.") === 0;
  window.CALLINOID_API_BASE = isLocal ? "" : "https://callinoid-backend.onrender.com";
})();
