import Link from "next/link";
import { Brand } from "../../components";
import CreateAdForm from "./form";

export const metadata = { title: "Create ad · CREEPTEE HQ" };

export default function CreateAdPage() {
  return (
    <div className="wrap narrow">
      <header className="top">
        <Link href="/" style={{ textDecoration: "none" }}>
          <Brand />
        </Link>
        <nav className="controls">
          <Link className="btn" href="/actions">
            All actions
          </Link>
        </nav>
      </header>
      <div className="ph">
        <h1 className="pagetitle">Create ad</h1>
        <span className="meta">Real-looking flat lays with Google Nano Banana</span>
      </div>
      <CreateAdForm />
    </div>
  );
}
