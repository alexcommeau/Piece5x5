# Complexe 25

Prototype privé d'un jeu d'évasion multijoueur en 3D isométrique, jouable à 2–6 invités dans une room accessible par code ou lien.

## Fonctionnalités

- modes Coopération (2–6) et Suspicion (4–6) ;
- presets Débutant et Expert Suspicion issus des règles fournies ;
- plateau Three.js / React Three Fiber avec interactions souris et tactiles ;
- programmation secrète, actions, salles, rôles et conditions de victoire validés par le serveur ;
- une instance Cloudflare Durable Object persistante par room ;
- reconnexion par jeton de reprise, chat texte et invitations non listées ;
- interface française structurée pour une future traduction.

## Développement local

Prérequis : Node.js 22.13 ou plus récent.

```bash
npm install
npm run dev:rooms
npm run dev
```

Le frontend écoute sur `http://localhost:3000` et le serveur de rooms sur `http://localhost:8787`. Copiez `.env.example` vers `.env.local` pour changer l'adresse publique du Worker.

## Vérification

```bash
npm run typecheck
npm run lint
npm test
```

## Architecture

- `app/` : pages, lobby, plateau 3D et contrôles de partie ;
- `game/` : types, protocole, presets et moteur déterministe partagé ;
- `room-server/` : Worker WebSocket et Durable Object autoritaire ;
- `tests/` : invariants du moteur et rendu de production.

Le navigateur ne reçoit jamais le type des salles cachées, les rôles non révélés ou la programmation des autres joueurs. Le jeton de reprise est conservé uniquement sur l'appareil et seule son empreinte SHA-256 est persistée côté serveur.

## Limites du prototype

Les modes Compétition, Équipe et Solo, le matchmaking public, les comptes, la voix intégrée, les spectateurs et les replays ne font pas partie de cette version. Les visuels sont originaux ; aucune illustration du jeu de plateau n'est réutilisée.
