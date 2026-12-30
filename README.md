# Ascèse

> *Ascèse* : discipline que l’on s’impose, exercice régulier pour progresser.

PWA personnelle de planification d’entraînement vers le **Desertus Bikus** (10 avril 2027, 1 300 km, 13 000 m D+, 7 jours max).
Mobile Android, une main, en français, données locales uniquement, fuseau Europe/Paris.

**État : `main` à jour (motivation comprise). Méthode v2 et sortie de 6 h en mars sur la branche `sortie-6h`.**

## Utilisation

### Le programme
Au premier lancement, la vue Semaine propose **« Générer mon programme »** : 22 semaines du 9 novembre au 10 avril, avec phases, semaines allégées, congés de Noël, voyage de février et contenu détaillé de chaque séance. Tout reste modifiable (reporter, échanger, annuler, éditer).

Paramètres → Programme : volume de départ, pic, et **« Recalculer à partir du … »** (suit la règle d’adaptation : un plan suivi à 75 % ou plus ne change pas ; le réalisé et les semaines passées sont conservés, les séances générées non faites sont remplacées). Paramètres → Disponibilités : minutes par jour, jours à Paris, jour du foot, congés, voyages et indisponibilités.

### La confirmation de chaque semaine
Du **samedi au dimanche**, un bandeau « Confirme ta semaine du … » apparaît (et le **lundi/mardi** si la semaine en cours n’est pas confirmée). Le bilan affiche :
- la semaine écoulée : heures d’endurance faites sur l’**objectif du programme**, taux de réalisation, séances non faites ;
- le **rythme réel** (4 dernières semaines normales) et l’objectif de la semaine ;
- des **propositions chiffrées** (le chiffre qui la justifie en gros, le seuil à côté), chacune acceptable ou ignorable ;
- la semaine prévue, puis **« Confirmer la semaine »**.

Aucune proposition n’est appliquée sans ton accord, et chaque choix accepté s’annule depuis le bandeau.

**Notifications** (Paramètres → Application) — rappel du dimanche : chaque dimanche à 19 h (heure de Paris), une notification « Bilan de la semaine · phase — 3h55 d’endurance sur 4h00 (98 %), dont 3h25 de vélo. Planifie ta semaine du 14 déc. : 4h30 prévues. » Un tap ouvre le bilan. La notification arrive **vide** : le texte est écrit par le téléphone à partir de sa base (`public/push-sw.js`), aucune donnée d’entraînement ne passe par le service de notification. Côté Netlify : `netlify/functions/push.mjs` (abonnement, essai) et `push-weekly.mjs` (envoi planifié, production seulement) ; les clés de notification sont créées toutes seules dans Netlify Blobs ; même accès que la sauvegarde en ligne (`ASCESE_BACKUP_KEY`), rien d’autre à configurer.

Le bilan affiche aussi la semaine écoulée **par rapport à l’objectif** (objectif atteint / presque / en dessous, écart, vélo au global, sortie longue faite ou non, semaine tenue, suivi du programme) et permet de cocher **les jours à Paris** de la semaine à planifier, avec « Réajuster la semaine » si des séances ne collent plus.

**Animations** (`src/ui/motion.ts`, fin de `src/index.css`), sans bibliothèque : transitions d'écran du navigateur (View Transitions) entre onglets et d'une semaine à l'autre (flèches ou glissé à gauche/droite sur l'écran), groupes de jours qui apparaissent l'un après l'autre, carte qui s'enfonce au toucher, coche qui se dessine sur « Fait », carte qui glisse vers son nouveau jour après un report ou un échange (et revient si on annule), panneaux qui montent avec un léger rebond et se ferment en les glissant vers le bas, heures qui défilent et barres qui se remplissent. 150 à 250 ms ; tout est coupé par le réglage « Vibrations et animations » et quand le téléphone demande de réduire les animations.

**Débrief après chaque séance récupérée** (`src/engine/debrief.ts`) : la séance faite est comparée au prévu.
- **Durée** : complète (≥ 90 %), un peu courte, écourtée (< 75 %), plus longue (> 120 %).
- **Intensité** : au home-trainer, la puissance moyenne face à la moyenne visée par les blocs (% FTP, récupérations comprises ; une endurance au-dessus de la Z2 est signalée) ; dehors et en course, la FC moyenne face à la zone visée, ou à la FC attendue sur l’ensemble des blocs quand la séance mélange des zones.
- **Mesures manquantes** : watts et FC au home-trainer, FC dehors et en course, plus l’effort perçu. La carte affiche « À compléter » jusqu’au débrief. Les mesures saisies à la main sont gardées aux récupérations suivantes tant qu’intervals.icu n’en fournit pas.
- Après une récupération, le bandeau propose « Débrief » ; la fiche séance montre l’analyse sous le réalisé. En option (activée par défaut), une notification « Séance récupérée » à 14 h ou 23 h quand intervals.icu a une séance nouvelle ; un tap ouvre son débrief. Le service worker demande seulement au serveur s’il s’agit du bilan ou d’une séance (`/api/push?action=last`, sans donnée d’entraînement). Seuils dans `CONFIG.debrief`.

**Récap de la semaine** : une seule ligne **Vélo** (extérieur et home-trainer additionnés, barre en deux couleurs avec le détail « dehors · home-trainer » dessous), puis course, natation, foot. Une sortie prévue dehors et faite sur Rouvy compte donc dans le même total.

**Objectif d’endurance de la semaine** (« X h d’endurance faites sur Y ») : Y est l’objectif fixé par le programme pour la semaine. Ajouter, déplacer ou supprimer des séances ne le change pas ; il ne bouge que si le programme est recalculé (Paramètres → Programme, d’après la dernière semaine de charge) ou adapté depuis le bilan.

### Gestes rapides

Chaque carte n’a qu’un bouton « ⋯ » : il ouvre un panneau avec toutes les actions, les jours de report et les séances à échanger. Les jours de report sont **autour de la date de la séance** (3 jours avant, une semaine après, jamais dans le passé), la date actuelle repérée « Prévue ».

| Je veux… | Comment | Taps |
|---|---|---|
| Créer une séance | « + » sur le jour → séance type | 2 |
| Reporter | « ⋯ » → jour | 2 |
| Échanger | « ⋯ » → l’autre séance | 2 |
| Annuler | « ⋯ » → Annuler (bandeau « Annuler » 5 s) | 2 |
| Fait comme prévu | « ⋯ » → Fait | 2 |
| Confirmer une séance recommandée | pastille « Recommandée · Confirmer » | 1 |
| Tout confirmer pour la semaine | carte de la semaine → « Tout confirmer » | 1 |
| Basculer HT ↔ extérieur, course ↔ natation | « ⋯ » → variante | 2 |

### Recommandée ou confirmée
Les séances proposées par le programme sont **recommandées** : bord pointillé, fond transparent, pastille « Recommandée · Confirmer ». Une fois **confirmées** (pastille, « Tout confirmer », bilan de la semaine, ou dès que tu reportes ou échanges la séance), elles deviennent des cartes pleines. Les séances ajoutées à la main sont confirmées d’office.

### Jours à Paris et foot
En haut de la vue Semaine, un point sous chaque jour :
- semaine **sans** Paris : un tap pose **2 jours** à partir du jour touché ;
- ensuite, **chaque tap ajoute ou retire un jour** (1 seul jour, 3 jours, jours séparés…) ;
- « modifier » ouvre le panneau de la semaine : jours à cocher, **Aucun jour**, **Semaine type**, et « Replanifier la semaine » si quelque chose ne colle plus.

Le **foot est obligatoire le lundi et le jeudi, sauf à Paris**, et prioritaire : rien d’autre n’est prévu ces jours-là. À Paris, course uniquement. Avec Paris mardi-mercredi (foot lundi et jeudi), aucun matin de semaine n’est compatible avec la règle R7 pour la séance structurée : elle est **intégrée à la sortie du samedi** (efforts en zone de FC).

### Évaluation de la semaine (retard, avance, ajustements)
En haut de chaque semaine en cours ou à venir :
- **suivi du programme** : heures d’endurance faites / prévues sur les 4 dernières semaines terminées depuis la dernière adaptation → *Adapté*, *En retard* (< 75 %), *Dans le plan*, *En avance* (> 110 %) ;
  - si la dernière semaine de charge est faite à moins de 75 % → « Adapter le programme » (annulable) ;
  - en avance → « Recalculer » ou « Relever le pic à … et recalculer » si ton rythme dépasse le pic ;
- **ce qui ne colle plus** (séance un jour à Paris, autre chose qu’un foot un lundi ou jeudi, foot manquant, intense à côté du foot, deux séances le même jour), sur les séances recommandées comme confirmées → « Replanifier la semaine » : aperçu avant/après, puis « Appliquer » (annulable). Les séances faites et ajoutées à la main sont gardées ; une séance identique reste en place avec sa confirmation.

### Sortie de 6 h et plus (mars)
Une carte dans la vue Mois (et un lien dans « Ma progression », plus longue sortie) ouvre le calendrier de mars :
- **durée** 6, 7, 8 ou 9 h (km estimés), option **vélo chargé** ;
- chaque jour est **recommandé ★** (samedi des longs week-ends : la grande journée devient la sortie longue), **possible** (autres week-ends, vendredi posé) ou **grisé** (travail, Paris, foot, affûtage, déjà fait), avec la raison et la séance remplacée ;
- poser ou déplacer la sortie **réajuste la semaine** autour (les autres séances proposées sont recalculées, rien d’autre n’est touché) ; annulable depuis le bandeau ;
- la séance est un jalon : confirmée, gardée lors d’un recalcul du programme, et « ⋯ » renvoie vers ce calendrier plutôt que vers un report simple.

### Phases du programme
Un fil en haut des vues Semaine et Mois : une case par semaine colorée par phase (Base sable, Développement abricot, Spécifique terre cuite, Affûtage vert), plus basse pour les semaines allégées ou de voyage, plus haute pour les blocs ; la semaine affichée est encadrée, un tap ouvre une semaine. Dans le calendrier du mois, chaque ligne prend la teinte de sa phase, avec le nom de la phase quand elle change.

### Strava
Paramètres → Connexions → **Strava**. La Suunto envoie déjà les activités sur Strava ; Ascèse les récupère :
- **à l’ouverture** de l’appli et **à chaque retour dedans** (au plus toutes les 30 min), plus un bouton « Synchroniser » ;
- **discipline** : d’abord le **titre** (« Football » en *Workout* → foot ; « Rouvy », « Zwift », « HT » → home-trainer ; « gravel », « vélo », « route », « VTT » → gravel ; « footing », « course » → course ; « natation », « piscine » → natation ; « enduro », « moto » → enduro), puis le type Strava, puis l’indicateur home-trainer. Le reste (marche, muscu…) est ignoré et listé ;
- **rapprochement** : même jour, même discipline, sans regarder la durée ni le contenu (une sortie prévue dehors et faite sur Rouvy valide la séance, qui passe à « faite ») ; sinon l’activité apparaît en « non prévue ». Un « Fait » saisi à la main ce jour-là est remplacé. Aucune activité n’est importée deux fois.

Mise en place (une fois) : créer une application sur `strava.com/settings/api` (domaine de rappel = l’adresse Netlify), puis dans Netlify → *Site configuration* → *Environment variables* : `STRAVA_CLIENT_ID` et `STRAVA_CLIENT_SECRET`, et redéployer. L’écran Strava de l’appli détaille ces étapes. Le secret reste chez Netlify (fonction `netlify/functions/strava.mjs`, qui ne stocke rien) ; les jetons restent sur le téléphone et ne sont pas exportés. Scope demandé : `activity:read_all` (laisser cochées les activités privées).

Limites : pas de synchronisation quand l’appli est fermée (il faudrait stocker les jetons sur un serveur : phase 4) ; une activité supprimée sur Strava n’est pas retirée d’Ascèse.

### intervals.icu (Suunto et Rouvy) — à privilégier
Paramètres → Connexions → **intervals.icu**. intervals.icu reçoit les activités de la Suunto **et** de Rouvy ; Ascèse les y lit **chaque jour à 14 h et 23 h** (heure de Paris, fonction planifiée `netlify/functions/intervals-sync.mjs`, qui garde un relevé dans Netlify Blobs). Le téléphone récupère ce relevé à l’ouverture, au retour dans l’appli et toutes les 15 min tant qu’elle est ouverte ; « Récupérer maintenant » relit intervals.icu tout de suite.

Règles d’intégration, dans l’ordre :
1. une activité **Rouvy** qui recouvre (même jour, heures qui se chevauchent) une activité **Suunto** : seule la Rouvy est gardée, complétée par les mesures de la montre qui lui manquent (fréquence cardiaque surtout) ;
2. une activité Rouvy seule est gardée et **remplace** le réalisé saisi dans Ascèse (même jour, même discipline) ;
3. une activité Suunto seule est gardée et remplace aussi le réalisé saisi ;
4. un réalisé saisi dans Ascèse sans activité correspondante est **conservé**.

Sur les cartes, une séance faite affiche d’abord le **réalisé** (vert, gras : durée, distance, D+, puissance moyenne), puis le prévu en discret ; pour le foot et la course, seul le réalisé. La puissance moyenne est celle calculée par intervals.icu depuis le fichier Rouvy (`icu_average_watts`), sauf si elle y est marquée à ignorer.

Rouvy n’a pas de source dédiée dans l’API d’intervals.icu : il est reconnu au nom de l’appli connectée (`oauth_client_name`), de l’appareil ou au titre qui commence par « Rouvy ». Strava ne transmet pas ses activités à l’API d’intervals.icu (résumé sans durée) : une activité Strava passe après toutes les autres et, sans détail, est ignorée avec la raison.

Une saisie remplacée n’est pas effacée : elle est archivée (table `archive`), son effort perçu et ses notes passent sur l’activité, et « Désactiver et rétablir mes saisies » remet tout comme avant. Une activité supprimée chez intervals.icu est retirée (sa saisie archivée revient). La discipline se lit comme pour Strava (titre, puis type : `VirtualRide` → home-trainer). Historique lu depuis le 14 sept 2026 (8 semaines avant le plan). Quand intervals.icu est activé, l’import Strava direct est suspendu (pas de double compte) et ses activités sont remplacées comme les saisies.

Mise en place (une fois) : sur intervals.icu, *Settings → Developer Settings* : clé API et identifiant d’athlète (`i…`). Dans Netlify → *Environment variables* : `INTERVALS_API_KEY`, `INTERVALS_ATHLETE_ID`, et `ASCESE_BACKUP_KEY` (déjà là si la sauvegarde en ligne est active : sa phrase secrète protège aussi le relevé). Redéployer, puis « Activer et importer l’historique » : une sauvegarde en ligne est faite juste avant.

### Motivation
Principe : récompenser la **régularité et les bonnes décisions**, jamais le volume en plus du plan. Toutes les valeurs dans `CONFIG.gamification`.
- **Prêt pour le Desertus (… %)** : ce qui a réellement été fait, comparé à ce que l’épreuve demande. 5 composantes sur 100 : rythme réel sur les semaines terminées (25, objectif 8 h d’endurance par semaine), plus longue sortie (20, objectif 6 h), jours enchaînés avec 2 h de vélo ou plus (15, objectif 3), spécifique (15 : sortie chargée, sortie de nuit, sortie à 1 500 m de D+), régularité (25 : semaines tenues sur l’ensemble du programme). La composante où il reste le plus de points est mise en avant avec sa prochaine marche. Plan suivi à la lettre : environ 60 % à la fin (le pic de 5h30 ne couvre pas tout ce que demande le Desertus, et la jauge le dit).
- **Semaines tenues** : semaine de charge ou bloc tenue si les séances clés sont faites (ou laissées tombées proprement, aucune laissée « non faite ») et au moins 60 % des heures prévues ; semaine allégée ou affûtage tenue si l’on reste entre 40 % et 110 % du prévu (respecter le repos compte) ; voyage tenu avec une sortie. **Un joker par mois** sauve une semaine difficile. Série en cours, record, et ce qu’il reste pour tenir la semaine en cours.
- **Niveaux** : points = minutes × effort perçu (RPE de l’activité, sinon celui de la séance, sinon une valeur par sport), **plafonnés chaque semaine à la charge prévue** ; +150 par semaine tenue. Novice → Pèlerin (5 000) → Nomade (15 000) → Méhariste (28 000) → Ascète du désert (42 000) → **Finisher** (une sortie vélo pendant le Desertus). Programme suivi à la lettre : Ascète du désert la semaine de l’épreuve.
- **Petits plaisirs** : vibration et éclat discret sur « Fait » (+ points dans le bandeau), carte animée pour une semaine tenue ou un niveau atteint (fêtés une seule fois), image de la semaine à partager (menu de partage Android) depuis « Ma progression ». Désactivable dans Paramètres → Application ; pas d’animation si le téléphone demande moins de mouvements.

Accès : le bandeau à 3 tuiles sous le compte à rebours (jauge, série, niveau) ouvre « Ma progression ».

### Thème et couleurs
Paramètres → Application → **Automatique / Jour / Nuit** (automatique suit le téléphone). Couleurs « sport » : dégradé orange → rouge pour les actions principales, l’onglet actif et le bandeau d’objectif (compte à rebours J-xx), barre de navigation bleu nuit, phases en bleu (base), ambre (développement), orange vif (spécifique) et vert (affûtage). Contraste du texte d’accent : 4,7:1 sur fond blanc.

### Sauvegarde en ligne
Les données restent sur le téléphone d’une version à l’autre de l’appli (un déploiement ne touche pas IndexedDB). La sauvegarde en ligne protège contre une désinstallation, un effacement des données de Chrome ou un changement de téléphone :
- **chiffrée sur le téléphone** (AES-GCM 256, clé dérivée de la phrase secrète par PBKDF2) : Netlify ne stocke que du chiffré ;
- envoyée **automatiquement** à l’ouverture, toutes les 2 minutes s’il y a du nouveau, et en quittant l’appli ; 30 versions quotidiennes conservées ; restauration de n’importe laquelle ;
- stockée dans **Netlify Blobs** (fonction `netlify/functions/backup.mjs`, rien d’autre à créer) ;
- contient programme, séances, réalisé, séances types, objectif et paramètres (thème compris) ; **pas** la connexion Strava (à refaire sur un nouveau téléphone) ni la phrase secrète.

À faire une fois : choisir une phrase secrète (12 caractères ou plus, à noter), l’ajouter dans Netlify → *Environment variables* sous `ASCESE_BACKUP_KEY`, redéployer, puis la saisir dans Paramètres → Sauvegarde. Sur un nouveau téléphone : installer l’appli, saisir la même phrase, la dernière sauvegarde est proposée.

### Paramètres
Rangés par rubriques : **Entraînement** (Programme, Disponibilités, Objectif), **Profil** (Profil et zones, Séances types), **Connexions** (Strava, intervals.icu), **Données et application** (Sauvegarde, Application). Chaque rubrique s’ouvre dans son panneau.

### Vue Mois
Deux affichages : **Séances** (un point par séance, plein si faite, rouge si non faite) et **Disciplines** (un rond par discipline et par jour, **ronds imbriqués** si plusieurs disciplines, la plus longue à l’extérieur, légende en dessous). La liste des semaines indique phase, type de semaine et confirmation.

## Le programme généré

| Période | Phase | Semaines |
|---|---|---|
| 9 nov → 28 déc | Base | charge, allégée le 23 nov et le 14 déc, **bloc des congés** du 1er au 3 janv (3 longues journées, sans foot pendant les congés) |
| 4 janv → 8 févr | Développement | montée vers **8 h d’endurance** (7h de vélo) fin janvier, allégée le 4 janv et le 1er févr, **voyage course uniquement** du 6 au 20 févr |
| 15 févr → 28 mars | Spécifique | **3 longs week-ends de 3 jours** (pose les vendredis 26 févr, 12 mars et 26 mars) avec semaine allégée entre deux, sortie qui finit de nuit, vélo chargé, répétition générale le dernier |
| 29 mars → 10 avril | Affûtage | déblocage, volume −40 % puis −65 %, pas de foot la semaine de l’objectif |

Semaine type (Paris mardi-mercredi) : lundi et jeudi foot, vendredi à la maison (course, ou home-trainer le soir quand le volume le demande), samedi sortie longue avec la séance structurée intégrée (clé, variante home-trainer), dimanche seconde sortie. Quand Paris tombe sur d’autres jours, les jours à la maison libérés reçoivent la séance structurée (home-trainer, mode ERG, le matin ou le soir) et la course ; la course ne va à Paris (2e jour) qu’en dernier recours. Les jours à la maison sans foot acceptent un home-trainer le soir jusqu’à 1h30.

Volume **d’endurance** (vélo, course, natation ; le foot s’ajoute) — **méthode v2** : la tendance monte de 10 % par semaine (les semaines allégées sont un creux, pas un retour en arrière) jusqu’au pic de **8 h**, longs week-ends jusqu’à **~10 h**. Dernière semaine de charge faite à 75 % ou plus : le plan continue ; de 50 à 75 % : il se stabilise ; en dessous : il baisse de 20 %. Sortie longue : +45 min par marche, environ 2h30 laissées au dimanche et à la semaine.

> **Où en est la préparation.** Plan suivi à la lettre : 7 à 10 h de vélo par semaine de mi-janvier à fin mars, plus longue sortie ~4h45, 3 longs week-ends d’environ 10 h ; la jauge « Prêt pour le Desertus » finit vers 89 %. Ce qui manque encore : une sortie de 6 h et plus (à ajouter si tu poses une journée, idéalement une sortie test de 200 km début mars) et du dénivelé (1 500 m sur une sortie).

## Règles appliquées (valeurs dans `src/engine/config.ts`)

| Règle | Où |
|---|---|
| R1 rythme réel sur 4 semaines (semaines allégées, voyage, affûtage et semaines exclues ignorées) | `review.ts` `realRhythm` |
| R2 séance manquée : laisser tomber, ou déplacer si clé et semaine pas chargée ; jamais automatique | bilan |
| R3 adaptation : dernière semaine de charge ≥ 75 % le plan monte, 50–75 % il se stabilise, < 50 % il baisse de 20 % ; un bloc ≤ 1,5 × la plus grosse semaine des 4 dernières | `adapt.ts` + bilan |
| R4 1 à 2 séances clés, les optionnelles sacrifiées en premier | construction + bilan |
| R5 semaine allégée −30 % toutes les 3 à 4 semaines | macro-plan |
| R6 alerte extérieur / home-trainer / extérieur (montage 10 min) | bilan |
| R7 pas d’intense la veille, le jour ou le lendemain du foot | construction + bilan |
| R8 extérieur en semaine seulement entre l’aube et le crépuscule civils de Bordeaux (calcul local) | `sun.ts` |
| R9 course ↔ natation : bascule manuelle en 1 tap (automatique avec la météo en phase 3) | variante |
| R10 macro-phases ; niveau atteignable < 70 % du pic → proposer de revoir l’objectif | macro-plan + bilan |

## Développement

```bash
npm install
npm run dev        # serveur local
npm test           # tests unitaires (Vitest) : 180 tests
npm run build      # vérification TypeScript + build PWA
npm run icons      # régénère les icônes PNG depuis public/favicon.svg
```

`.npmrc` active `legacy-peer-deps` (un conflit de dépendances optionnelles de Vitest fait planter `npm install` sinon).

## Architecture

```
src/engine/        TypeScript pur, testé, sans React ni Dexie
  config.ts        toutes les valeurs numériques
  planner.ts       macro-plan (phases, types de semaine, volumes) + construction des semaines
  workouts.ts      séances paramétrées (HT ERG, extérieur FC/RPE, sortie longue, course, natation)
  levels.ts        niveau de chaque semaine (équivalent semaine de charge)
  adapt.ts         adaptation du programme, garde-fou des blocs, base de la sortie longue
  review.ts        rythme réel, plafond, recommandations chiffrées, semaine à confirmer
  evaluate.ts      signalements, suivi du programme (retard/avance), reconstruction d’une semaine
  milestone.ts     créneaux de la sortie de 6 h en mars (recommandé, possible, indisponible)
  gamification.ts  jauge de préparation, semaines tenues (joker), points plafonnés et niveaux
  strava.ts        classement des activités Strava (titre puis type), conversion, rapprochement jour + discipline
  intervals.ts     intervals.icu : origine Rouvy / Suunto, dédoublonnage (règles 1 à 3), conversion
netlify/functions/strava.mjs   relais Strava (échange du code, jetons, activités), sans stockage
netlify/functions/backup.mjs   sauvegarde en ligne chiffrée (Netlify Blobs, 30 versions)
netlify/functions/intervals.mjs       relais intervals.icu (relevé des activités dans Netlify Blobs)
netlify/functions/intervals-sync.mjs  relecture planifiée à 14 h et 23 h (heure de Paris)
netlify/tests/                 tests des fonctions (hors du dossier des fonctions, sinon Netlify les déploie)
  sun.ts           aube, lever, coucher, crépuscule (Bordeaux, sans API)
  status.ts, stats.ts, zones.ts, dates.ts, library.ts, backup.ts, activity.ts
src/db/            Dexie : schéma v5 (v5 : tables intervals et archive, ajoutées sans toucher aux données), actions, programme, intégration intervals.icu
src/ui/            vues Semaine, Mois, Paramètres, fiche séance, bilan
```

- La base IndexedDB garde son nom technique `desertusplan` : la renommer effacerait les données. Les sauvegardes s’appellent désormais `ascese-AAAA-MM-JJ.json` ; les anciennes restent importables.
- Polices embarquées (hors ligne) : Inter pour le texte, Outfit pour les titres et les chiffres.
- Illustrations des disciplines : pictogrammes au trait dessinés en SVG (`SportGlyph.tsx`), dans la couleur de chaque discipline sur une pastille teintée ; plus d’emojis.
- Couleurs des disciplines : palette vérifiée (écart de couleur ≥ 15 entre toutes les paires en vision normale, clair et sombre). Pour les daltoniens, l’orange et le vert restent proches : la légende et le détail au tap font foi. L’enduro, rare, est en gris.

## Décisions prises avec toi

| Sujet | Décision |
|---|---|
| Volume | En heures d’**endurance** : 3h au départ, **pic 8h** (méthode v2), le foot s’ajoute. Home-trainer le soir possible les jours à la maison. |
| Bloc | niveau × 1,30 (congés, ou vendredi posé en spécifique, davantage si le foot est au repos), au plus 1,5 × ma plus grosse semaine récente, suivi d’une allégée. |
| Home-trainer | Rouvy, montage 10 min. Export `.zwo`/`.mrc` : à faire (voir ci-dessous). |
| Disponibilités | 7h30–8h30 en semaine ; Paris mardi-mercredi par défaut, réglable semaine par semaine (course seulement) ; **foot lundi et jeudi obligatoire sauf à Paris, prioritaire** ; week-end jusqu’à 6 h/jour ; pas de double séance. |
| Recalcul | Les séances recommandées **et** confirmées qui ne collent plus sont signalées ; la replanification est proposée avec aperçu, jamais appliquée seule. |
| Exceptions | Noël du 24 déc au 1er janv (congés), étranger du 6 au 20 févr (course uniquement). |
| Charge | sRPE (durée × RPE), TSS en info sur HT (phase 3). |

## Ce qui reste

**Phase 1** : export des séances home-trainer vers **Rouvy** (`.zwo` / `.mrc`), jalons intermédiaires (sortie test 200 km…) pris en compte par le générateur.
**Phase 2** : Strava et intervals.icu faits (voir ci-dessus). Reste : import manuel FIT/GPX.
**Phase 3** : bascule course/natation automatique selon Open-Meteo, alertes de logistique home-trainer plus fines, charge sRPE.
**Phase 4** : notification du dimanche faite (voir ci-dessus).
