import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div>
          <div style={{ fontFamily: "var(--serif)", fontSize: "1.05rem", color: "var(--text)" }}>Chain of Consequences</div>
          <div>PS-BLK-01 · Team Latent Space · Amrita Vishwa Vidyapeetham, Coimbatore</div>
          <div className="small">Hackathon prototype. Test networks and valueless test tokens only.</div>
        </div>
        <nav className="footer-links" aria-label="Footer">
          <Link href="/demo">Guided demo</Link>
          <Link href="/team">About the team</Link>
          <Link href="/privacy">Privacy Policy</Link>
          <Link href="/terms">Terms &amp; Conditions</Link>
        </nav>
      </div>
    </footer>
  );
}
