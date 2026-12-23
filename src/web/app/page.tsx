import { Link, useParams } from "react-router";
import probe from "../probe.json";

export default function Page() {
  const { collection, id } = useParams();
  const page = probe.pages.find(({ path }) => path === `/${collection}/${id}`);
  if (!page) throw new Error("Unknown probe page");
  return (
    <main>
      <title>{page.title}</title>
      <meta property="og:title" content={page.title} />
      <h1>{page.title}</h1>
      <Link to="/">SSG probe</Link>
    </main>
  );
}
