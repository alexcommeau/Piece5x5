"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import { createRoom } from "@/app/lib/room-client";
import type { BoardPreset, GameMode } from "@/game/types";
import { HeroScene } from "./HeroScene";

export function HomeClient() {
  const [nickname, setNickname] = useState("");
  const [mode, setMode] = useState<GameMode>("cooperation");
  const [preset, setPreset] = useState<BoardPreset>("beginner");
  const [joinCode, setJoinCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitCreate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const session = await createRoom(nickname.trim(), mode, mode === "cooperation" ? "beginner" : preset);
      window.location.assign(`/room/${session.roomCode}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "La création a échoué.");
      setBusy(false);
    }
  }

  function submitJoin(event: FormEvent) {
    event.preventDefault();
    const code = joinCode.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 8);
    if (code.length !== 8) return setError("Le code d'invitation contient 8 caractères.");
    window.location.assign(`/room/${code}`);
  }

  return (
    <main className="landing-shell">
      <nav className="topbar" aria-label="Navigation principale">
        <Link className="wordmark" href="/" aria-label="Complexe 25, accueil">
          <span className="wordmark-mark">25</span><span>COMPLEXE</span>
        </Link>
        <Link className="nav-link" href="/regles">Règles du complexe</Link>
      </nav>

      <section className="hero-section">
        <div className="hero-copy">
          <p className="eyebrow"><span /> Prototype multijoueur privé</p>
          <h1>Survivre.<br />Comprendre.<br /><em>Sortir.</em></h1>
          <p className="hero-lede">Vingt-cinq salles. Huit tours. Une seule issue. Coopérez — mais gardez toujours un œil sur ceux qui prétendent vous aider.</p>
          <div className="hero-stats" aria-label="Caractéristiques du jeu">
            <span><strong>2—6</strong> joueurs</span><span><strong>5×5</strong> salles</span><span><strong>∞</strong> soupçons</span>
          </div>
        </div>
        <div className="hero-visual" aria-label="Aperçu isométrique du complexe">
          <HeroScene /><div className="hero-scanline" /><span className="hero-coordinate">SECTEUR // 25-A</span>
        </div>
      </section>

      <section className="access-deck" aria-labelledby="access-title">
        <div className="access-heading">
          <p className="eyebrow"><span /> Accès sécurisé</p><h2 id="access-title">Entrez dans le complexe</h2>
          <p>Créez une nouvelle room ou utilisez le code transmis par votre hôte.</p>
        </div>
        <form className="access-card create-card" onSubmit={submitCreate}>
          <div className="card-index">01</div><h3>Créer une room</h3>
          <label>Votre pseudo<input value={nickname} onChange={(event) => setNickname(event.target.value)} minLength={2} maxLength={24} placeholder="Ex. Nova" required /></label>
          <fieldset><legend>Mode de jeu</legend><div className="segmented">
            <button type="button" className={mode === "cooperation" ? "active" : ""} onClick={() => { setMode("cooperation"); setPreset("beginner"); }}>Coopération</button>
            <button type="button" className={mode === "suspicion" ? "active" : ""} onClick={() => setMode("suspicion")}>Suspicion</button>
          </div></fieldset>
          {mode === "suspicion" && <label>Composition<select value={preset} onChange={(event) => setPreset(event.target.value as BoardPreset)}><option value="beginner">Débutant</option><option value="expert-suspicion">Expert — Suspicion</option></select></label>}
          <button className="primary-button" type="submit" disabled={busy || nickname.trim().length < 2}>{busy ? "Verrouillage…" : "Générer l'invitation"}<span aria-hidden>↗</span></button>
        </form>
        <form className="access-card join-card" onSubmit={submitJoin}>
          <div className="card-index">02</div><h3>Rejoindre une room</h3>
          <label>Code d'invitation<input className="code-input" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase())} maxLength={8} placeholder="Q7M9K2PX" required /></label>
          <p className="field-note">Le code se trouve dans le lien partagé par l'hôte. Aucune inscription n'est nécessaire.</p>
          <button className="secondary-button" type="submit">Rejoindre le groupe<span aria-hidden>→</span></button>
          <div className="privacy-note"><span>◉</span> Room non listée · identité invitée · reprise automatique</div>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
      <footer className="site-footer"><span>PROTOTYPE PRIVÉ // 2026</span><p>Une adaptation expérimentale avec une direction artistique originale.</p></footer>
    </main>
  );
}
