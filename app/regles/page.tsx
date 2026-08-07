import Link from "next/link";

const rooms = ["Vide", "Vortex", "Vision", "Piégée", "Mobile", "Contrôle", "Illusions", "Inondable", "Bain d'acide", "Chambre froide", "Chambre noire", "Mortelle"];

export default function RulesPage() {
  return <main className="rules-shell">
    <nav className="topbar"><Link className="wordmark" href="/"><span className="wordmark-mark">25</span><span>COMPLEXE</span></Link><Link className="nav-link" href="/">Retour à l'accueil</Link></nav>
    <header className="rules-hero"><p className="eyebrow"><span /> Manuel candidat</p><h1>Comprendre pour <em>survivre.</em></h1><p>Cette aide reprend les règles utilisées par le moteur. Le serveur refuse les déplacements interdits et déclenche automatiquement les effets obligatoires.</p></header>
    <section className="rules-grid">
      <article className="rule-section"><span className="rule-index">01 / OBJECTIF</span><h2>Trouver la sortie</h2><p>Explorez le complexe, rejoignez tous la Room 25, déplacez-la jusqu'à une zone de sortie puis utilisez Contrôler pour l'extraire avant la fin du décompte.</p></article>
      <article className="rule-section"><span className="rule-index">02 / TOUR</span><h2>Programmer puis agir</h2><p>Chaque personnage programme secrètement deux actions différentes. Toutes les premières actions sont résolues dans l'ordre, puis toutes les secondes. Une action impossible est perdue.</p></article>
      <article className="rule-section"><span className="rule-index">03 / ACTIONS</span><h2>Quatre outils</h2><ul><li><strong>Regarder</strong> une salle adjacente sans la révéler.</li><li><strong>Se déplacer</strong> et appliquer l'effet de la salle.</li><li><strong>Pousser</strong> un personnage présent vers une salle adjacente.</li><li><strong>Contrôler</strong> une rangée qui ne traverse pas le centre.</li></ul></article>
      <article className="rule-section"><span className="rule-index">04 / SECRETS</span><h2>Ce que vous savez</h2><p>Les salles observées et les rôles restent privés. Vous pouvez indiquer un niveau de danger, mais ne devez ni montrer ni nommer une salle secrètement consultée. Une balise personnelle peut marquer une salle cachée.</p></article>
      <article className="rule-section"><span className="rule-index">05 / COOPÉRATION</span><h2>Huit tours</h2><p>De 2 à 6 joueurs, sans gardien. À 2 ou 3 joueurs, chacun contrôle deux personnages indépendants. Une seule élimination autorise encore une victoire partielle ; deux éliminations font perdre immédiatement.</p></article>
      <article className="rule-section"><span className="rule-index">06 / SUSPICION</span><h2>Dix tours</h2><p>De 4 à 6 joueurs. Les gardiens infiltrés cherchent à bloquer ou éliminer les prisonniers. Un gardien peut révéler son rôle et, dès le tour suivant, choisir librement deux actions différentes.</p></article>
      <article className="rule-section wide"><span className="rule-index">07 / SALLES</span><h2>Le complexe réagit</h2><p>Vert signifie sans danger, jaune signale un obstacle, rouge annonce un danger mortel. Une salle nouvellement révélée applique immédiatement son effet.</p><div className="room-types">{rooms.map((room) => <span className="room-type" key={room}>{room}</span>)}</div></article>
    </section>
  </main>;
}
