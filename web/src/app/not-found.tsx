import Link from "next/link";

export default function NotFound() {
  return (
    <div className="container page">
      <h1>Page not found</h1>
      <p className="lede">The page you asked for does not exist or you do not have access to it.</p>
      <Link className="btn btn-primary" href="/overview">Go to the overview</Link>
    </div>
  );
}
