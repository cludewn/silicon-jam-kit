import { useState } from "react";
import { Link, Links, Outlet, Scripts, useLocation } from "react-router";
import probe from "../probe.json";
import stylesheet from "./style.css?url";

export default function Root() {
  const [clicks, setClicks] = useState(0);
  const home = useLocation().pathname === "/";
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <link rel="stylesheet" href={stylesheet} />
        <Links />
      </head>
      <body>
        {home ? (
          <main>
            <title>SSG probe</title>
            <meta property="og:title" content="SSG probe" />
            <h1>SSG probe</h1>
            <ul>
              {probe.pages.map(({ path, title }) => (
                <li key={path}>
                  <Link to={path + "/"}>{title}</Link>
                </li>
              ))}
            </ul>
          </main>
        ) : (
          <Outlet />
        )}
        <button type="button" onClick={() => setClicks(clicks + 1)}>
          Clicks: {clicks}
        </button>
        <Scripts />
      </body>
    </html>
  );
}
