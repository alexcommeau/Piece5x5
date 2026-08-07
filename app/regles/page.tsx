import Link from "next/link";
import { RulesGuide } from "@/app/components/RulesGuide";

export default function RulesPage() {
  return <main className="rules-shell">
    <nav className="topbar"><Link className="wordmark" href="/"><span className="wordmark-mark">25</span><span>COMPLEXE</span></Link><Link className="nav-link" href="/">Retour à l'accueil</Link></nav>
    <header className="rules-hero"><p className="eyebrow"><span /> Manuel candidat</p><h1>Comprendre pour <em>survivre.</em></h1><p>Cette aide reprend les règles utilisées par le moteur. Le serveur refuse les déplacements interdits et déclenche automatiquement les effets obligatoires.</p></header>
    <RulesGuide />
  </main>;
}
