# Prompt de génération — Ascèse (version consolidée, 30 déc 2026)

Ce prompt décrit l'application telle qu'elle a été retenue après toutes les itérations (programme, méthode v2, Paris, foot, intervals.icu + Rouvy, motivation, sauvegarde, logo, notifications, débrief des séances, animations).

**Pour faire une version proche** :
- modifie le **bloc 1** (l'athlète, l'objectif, les dates, les disponibilités) ;
- garde le reste tel quel, ou retire les modules dont tu n'as pas besoin (§ 13 indique l'ordre de livraison).

Les valeurs chiffrées sont celles du code (`src/engine/config.ts`).

Colle tout ce qui suit la ligne dans Claude Code, dans un dépôt vide relié à Netlify.

---

Tu vas construire avec moi **Ascèse**, une application web progressive (PWA) personnelle qui planifie mon entraînement d'endurance vers une épreuve d'ultra-distance à vélo, l'ajuste à ce que je fais réellement, et me motive par la régularité.

## Façon de travailler

- **Interface :** tout en **français** (textes, dates, unités, messages). Tutoiement. Phrases courtes, sans jargon inutile.
- **Questions :** avant de coder, pose-moi les questions qui manquent, en une seule fois, numérotées. Propose une valeur par défaut pour chacune.
- **Livraison :** par phases (§ 13). Chaque phase se termine par une version utilisable, déployée et testée.
- **Moteur de règles :** en **TypeScript pur**, sans React ni base, couvert par des **tests unitaires**.
- **Valeurs numériques :** toutes dans **un seul fichier** `src/engine/config.ts`, commentées. Aucun nombre magique ailleurs.
- **Git :**
  - travaille sur une branche, pousse la branche ;
  - ne fusionne sur `main` (déployé automatiquement par Netlify) que quand je dis **« pousse en prod »** ;
  - jamais de `--amend` ni de force-push.
- **Avant chaque push :** `npm test` et `npm run build` passent. Pour un changement visible, vérifie le rendu dans l'appli (capture à 400 px de large).
- **Secrets :** uniquement dans les variables d'environnement Netlify, jamais dans le dépôt, jamais demandés dans la conversation.
- **Mes données :** ne jamais les perdre. Toute évolution de la base est **additive** et testée par une montée de version. Toute action destructrice est annulable ou rétablissable.

## 1. L'athlète et l'objectif (bloc à adapter)

| Sujet | Valeur |
|---|---|
| Épreuve | **Desertus Bikus**, départ le **10 avril 2027** : 1 300 km, 13 000 m D+, 7 jours maximum, en gravel, autonomie (vélo chargé), roulage de nuit possible. Environ 10 m D+/km. |
| Début du plan | lundi **9 novembre 2026** (22 semaines) |
| Lieu | **Bordeaux** (44.8378, −0.5792), fuseau **Europe/Paris** |
| Profil | FTP **184 W**, FC max **199**, FC repos **49**, VO2max 53,8 |
| Zones | puissance Coggan en 7 zones (bornes hautes 55/75/90/105/120/150 % FTP) ; FC en 5 zones (50/60/70/80/90/100 % FC max) |
| Volume de départ | **3 h d'endurance par semaine** (vélo, course, natation), plus longue sortie récente 2 h |
| Pic visé | **8 h d'endurance** par semaine ; longs week-ends jusqu'à ~10 h |
| Dernière semaine allégée | semaine du 26 octobre 2026 |
| Matériel | gravel ; home-trainer connecté avec **Rouvy** (mode ERG, montage/démontage 10 min) ; montre **Suunto** |
| Collecte des activités | **intervals.icu**, qui reçoit la Suunto et Rouvy |
| Disciplines | gravel extérieur, home-trainer, course à pied, natation, football, enduro (moto, rare) |

**Disponibilités par défaut** (toutes modifiables dans l'appli) :

| Jour | Matin (dès 7h30) | Soir (home-trainer) | Remarque |
|---|---|---|---|
| Lundi | 60 min | — | **foot 1h30 obligatoire** |
| Mardi | 60 min | 90 min | à **Paris** par défaut |
| Mercredi | 60 min | 90 min | à **Paris** par défaut |
| Jeudi | 60 min | — | **foot 1h30 obligatoire** |
| Vendredi | 60 min | 90 min | |
| Samedi | jusqu'à 6 h | — | |
| Dimanche | jusqu'à 6 h | — | |

- **Foot :** obligatoire le lundi et le jeudi **sauf quand je suis à Paris**, et prioritaire : rien d'autre n'est prévu ces jours-là. En mars, je peux le remplacer date par date par du vélo ou du repos.
- **Paris :** course à pied uniquement (pas de vélo). Les jours à Paris changent d'une semaine à l'autre.
- **Pas de double séance** dans la journée, hors home-trainer du soir les jours à la maison sans foot.
- **Exceptions connues :**
  - congés de Noël du **24 déc au 1er janv** (bloc de longues journées, sans foot) ;
  - étranger du **6 au 20 févr 2027** (course uniquement).

## 2. Le produit

- **Format :** PWA installable sur **Android**, pensée pour **une main**. Cibles tactiles de 44 px et plus, actions principales en bas d'écran, retour Android qui ferme les panneaux.
- **Données :** **locales d'abord**, dans IndexedDB sur le téléphone. L'appli fonctionne hors ligne. Le serveur ne sert qu'à la sauvegarde chiffrée et à la collecte des activités.
- **Dates et heures :** toujours en Europe/Paris. Les semaines vont du lundi au dimanche.
- **Principe directeur :** l'appli **propose**, je **décide**. Aucune modification du plan n'est appliquée sans mon accord. Chaque choix accepté s'annule.

## 3. Pile technique

- **Front :** React 19, Vite, TypeScript strict, Tailwind 4 (couleurs en variables CSS `--c-*`, thème clair et sombre).
- **Base locale :** Dexie 4 / IndexedDB. Le nom de la base est fixé une fois pour toutes : le changer efface les données.
- **PWA :** vite-plugin-pwa (generateSW, precache, icônes 192, 512 et maskable ; `workbox.importScripts: ['push-sw.js']` pour les notifications).
- **Tests :** Vitest et fake-indexeddb.
- **Serveur :** Netlify Functions v2 (`.mjs`, `export const config = { path }` ou `{ schedule }`) et Netlify Blobs pour le stockage.
  - Les tests des fonctions vont dans `netlify/tests/`, jamais dans `netlify/functions/` : Netlify y déploierait tout fichier comme une fonction.
- **Animations :** aucune bibliothèque ; View Transitions du navigateur et CSS (§ 8).
- **Polices embarquées** (hors ligne) : Inter pour le texte, Outfit pour les titres et les chiffres.

**Arborescence :**

```
src/engine/   règles pures et testées : config, planner (macro-plan + semaines), workouts (contenu des séances),
              levels et adapt (niveau de chaque semaine, adaptation du programme, garde-fou des blocs),
              review (rythme réel, plafond, propositions), evaluate (signalements, retard/avance, replanification),
              milestone (sortie de 6 h), gamification, intervals (dédoublonnage), debrief (qualité d'une séance),
              weekly (bilan face à l'objectif), sun (aube/crépuscule sans API), status, stats, zones, dates, library, backup
src/db/       Dexie : schéma versionné, actions (avec annulation), programme, intégrations
src/ui/       vues Semaine, Mois, Paramètres ; fiche séance ; bilan ; débrief ; motion.ts (animations) ; composants
public/push-sw.js   texte des notifications, écrit par le téléphone
netlify/functions/  backup.mjs, intervals.mjs, intervals-sync.mjs, push.mjs, push-weekly.mjs
netlify/lib/        webpush (VAPID), auth (partagés, non déployés comme fonctions)
netlify/tests/
```

## 4. Modèle de données

- **PlannedSession** (séance prévue) :
  - champs : date, discipline, environnement (extérieur / home-trainer), titre ;
  - cibles : durée, distance, D+, zones ;
  - contenu par blocs (échauffement, efforts, récupération) en % FTP, zone de FC ou RPE ;
  - priorité **clé** ou optionnelle ;
  - statut prévue / faite / reportée / annulée ;
  - date d'origine en cas de report ;
  - origine (générée ou ajoutée à la main) ;
  - **confirmée** oui ou non ;
  - variante alternative (home-trainer ↔ extérieur, course ↔ natation) ;
  - indicateur **jalon** (sortie de 6 h).
- **Activity** (réalisé) :
  - source : manuelle ou intervals.icu ; origine (Rouvy, Suunto, autre) ;
  - discipline, environnement, date, heure de début ;
  - durée, distance, D+, FC moyenne, **puissance moyenne**, RPE, notes, titre ;
  - identifiant externe ;
  - séance prévue rattachée.
- **WeekPlan** (une par semaine) : phase, type (charge, allégée, bloc, voyage, affûtage, objectif), **objectif d'heures d'endurance**, **niveau** (ce que vaudrait une semaine de charge à ce stade), plafond éventuel d'un bloc, début d'un programme adapté, confirmée, exclue du rythme réel.
- **Autres tables :**
  - **Templates** : bibliothèque de séances types ;
  - **Goal** : l'épreuve ;
  - **Settings** : profil, zones, disponibilités (semaine type, jours à Paris par semaine, exceptions), volume, thème, animations ;
  - **Recommendations** : propositions du bilan, acceptées ou ignorées ;
  - **Cloud** : phrase secrète, date de la dernière sauvegarde ;
  - **Intervals** : état de la connexion, dernier relevé, dernier rapport ;
  - **Archive** : saisies manuelles remplacées, rétablissables.

## 5. Le générateur de programme

- **Déclenchement :** au premier lancement, un bouton **« Générer mon programme »** crée les 22 semaines avec le contenu détaillé de chaque séance. Tout reste modifiable.
- **Recalcul :** Paramètres → Programme propose « Recalculer à partir du … ».
  - Il suit la règle d'adaptation (§ 6) : un plan suivi à 75 % ou plus ne change pas ; sinon il se stabilise ou baisse.
  - Le réalisé et les semaines passées sont conservés ; les séances générées non faites sont remplacées.
  - Les jalons sont gardés.

**Phases** (un fil coloré en haut des vues Semaine et Mois) :

| Période | Phase | Contenu |
|---|---|---|
| 9 nov → 28 déc | **Base** (bleu) | charge, allégées le 23 nov et le 14 déc ; **bloc des congés** 1er–3 janv (3 longues journées, sans foot) |
| 4 janv → 8 févr | **Développement** (ambre) | montée vers 8 h, allégées le 4 janv et le 1er févr ; **voyage course uniquement** du 6 au 20 févr |
| 15 févr → 28 mars | **Spécifique** (orange vif) | **3 longs week-ends de 3 jours** (vendredis posés 26 févr, 12 et 26 mars), **semaine de charge le 1er mars** (pas d'allégée après le bloc de reprise), allégée le 15 mars ; sortie qui finit de nuit ; vélo chargé ; répétition générale au dernier (~15h30, dont une sortie de 7 h) |
| 29 mars → 10 avril | **Affûtage** (vert) | déblocage, volume −40 % puis −65 % ; pas de foot la semaine de l'objectif |

**Volume, méthode v2.** Le volume s'exprime en heures d'**endurance** (vélo, course, natation), le foot s'ajoute en plus.
- **Progression :** la tendance monte de **10 % par semaine** jusqu'au pic de 8 h. Une semaine allégée est un creux, pas un retour en arrière.
- **Seuil de suivi :** la dernière semaine de charge décide de la suite (voir « Adaptation du programme », § 6).
- **Objectif réalisable :** si moins de 85 % de l'objectif d'une semaine tient dans les jours disponibles (départ en voyage le 6 février), l'objectif devient ce qui est prévu (2 h au lieu de 5h30).
- **Semaines types :**
  - **allégée** : −30 % toutes les 3 à 4 semaines ;
  - **bloc** : niveau × 1,30 (voir « Foot remplacé » pour le spécifique), au plus une toutes les 3 semaines (une sur deux en spécifique), suivie d'une allégée, et **jamais plus de 1,5 × ma plus grosse semaine faite sur les 4 dernières** ;
  - **retour de voyage** : × 0,9 ;
  - **affûtage** : × 0,6 puis × 0,35.
- **Sortie longue :**
  - au plus la plus longue **faite** ces 8 dernières semaines (ou prévue d'ici là) + 45 min ; en spécifique + 2 h, 8 h maximum ;
  - le samedi prend environ 55 % de la semaine et laisse ~2h30 au dimanche et à la semaine ;
  - le dimanche fait au plus 75 % du samedi ;
  - un bloc de 3 jours se répartit 28 / 44 / 28 %.
- **Estimations et arrondis :**
  - durées arrondies au quart d'heure ;
  - vitesse gravel 17 km/h, 15 km/h chargé ;
  - D+ par km : 8 en base, 10 en développement, 13 en spécifique, 10 en affûtage ;
  - variante home-trainer d'une sortie longue : 2 h maximum ;
  - journée posée ou de week-end : 6 h maximum (8 h en spécifique).
- **Foot remplacé :** chaque foot a trois états, joué, vélo 1h30 le soir, ou repos.
  - **vélo** : ces heures s'ajoutent à l'objectif de la semaine, les sorties longues ne sont pas raccourcies ;
  - **repos** une semaine de bloc : le bloc passe de × 1,30 à × 1,45 puis × 1,60 (1 puis 2 foots retirés) ; au dernier bloc, × 1,65 puis × 2 ;
  - par défaut, repos le jeudi avant un bloc et le lundi après (25 févr, 1er, 11 et 15 mars), puis tous les foots à partir du 22 mars ;
  - le lendemain d'un bloc est toujours au repos.
- **Bloc de Pâques :** le dernier bloc peut passer du vendredi-dimanche au **samedi-dimanche-lundi férié** (29 mars), sans jour à poser. Le lundi compte sur la semaine suivante.
- **Intensité en spécifique :** tempo 2 × 20' dans la sortie du samedi en charge, 2 × 10' en allégée.

**Semaine type (Paris mardi–mercredi).**
- **Lundi et jeudi :** foot.
- **Mardi et mercredi (Paris) :** footing de 30 min, puis 40 min dès le développement.
- **Vendredi (maison) :** course, ou home-trainer le soir si le volume le demande.
- **Samedi :** sortie longue avec la **séance structurée intégrée** (efforts en zone de FC, variante home-trainer). Raison : avec Paris mardi–mercredi et le foot lundi et jeudi, aucun matin de semaine ne respecte R7.
- **Dimanche :** seconde sortie, en enchaînement.
- **Si Paris tombe sur d'autres jours :**
  - les jours à la maison libérés reçoivent la séance structurée (home-trainer ERG, matin ou soir) et la course ;
  - la course ne va à Paris (2e jour) qu'en dernier recours ;
  - les jours à la maison sans foot acceptent un home-trainer le soir jusqu'à 1h30.

**Contenu des séances.** Séances paramétrées et progressives selon la phase :
- **home-trainer ERG :** sweet spot, tempo, seuil, VO2, déblocage, endurance Z2, récupération active ;
- **extérieur :** endurance Z2, tempo 3 × 12', sortie longue (avec efforts intégrés, chargée, finissant de nuit) ;
- **course :** footing, côtes 6 × 1', fractionné 10 × 30/30, sortie longue ;
- **natation :** endurance, technique, vitesse ;
- **foot :** 1h30, RPE 7.

Chaque séance a son déroulé par blocs, ses cibles en W et en FC calculées depuis mon profil, et une variante en 1 tap.

**Jalon « sortie de 6 h et plus » (mars).** Une carte dans la vue Mois ouvre le calendrier de mars.
- **Options :** durée 6, 7, 8 ou 9 h (km estimés), option vélo chargé.
- **Chaque jour est classé :**
  - **recommandé ★** : samedi des longs week-ends ;
  - **possible** : autres week-ends, vendredi posé ;
  - **grisé**, avec la raison : travail, Paris, foot, affûtage, déjà fait.
- **Effet :** poser ou déplacer la sortie réajuste la semaine autour (annulable). La séance est confirmée et gardée lors d'un recalcul.

## 6. Règles d'adaptation (R1–R10)

| Règle | Contenu |
|---|---|
| R1 | **Rythme réel** = moyenne des 4 dernières semaines « normales » (allégées, voyage, affûtage et semaines exclues ignorées), en remontant au plus 8 semaines |
| R2 | Séance manquée : la laisser tomber, ou la déplacer si elle est clé et que la semaine n'est pas chargée. Jamais automatique |
| R3 | La dernière semaine de charge décide : ≥ 75 % le plan monte, 50–75 % il se stabilise, < 50 % il baisse de 20 % (détail ci-dessous) |
| R4 | 1 à 2 séances **clés** par semaine ; les optionnelles sont sacrifiées en premier |
| R5 | Semaine allégée −30 % toutes les 3 à 4 semaines |
| R6 | Alerte sur une séquence extérieur / home-trainer / extérieur en 3 jours (montage de 10 min) |
| R7 | Pas d'intense la veille, le jour ou le lendemain du foot. Intense = RPE ≥ 7, ≥ 88 % FTP ou FC en zone 4 et plus |
| R8 | Extérieur en semaine seulement entre l'aube et le crépuscule civils (soleil à −6°) de Bordeaux, calculés localement |
| R9 | Course ↔ natation : bascule manuelle en 1 tap (automatique avec la météo plus tard) |
| R10 | Macro-phases. Niveau atteignable avant l'affûtage sous 70 % du pic → le dire et proposer de revoir l'objectif |

**Adaptation du programme.** Le **niveau** est ce que vaudrait une semaine de charge ; l'allégée, le bloc et l'affûtage en découlent.
- **Semaine jugée :** la dernière semaine de charge ou de bloc non exclue. Le dimanche, les séances encore prévues comptent comme faites. Sans aucune activité enregistrée depuis 8 semaines, le plan ne bouge pas.
- **≥ 75 % :** le plan continue de monter de 10 % par semaine.
- **50 à 75 % :** le niveau reste celui de la semaine jugée jusqu'à la prochaine semaine de charge.
- **< 50 % :** le niveau baisse de 20 %, et au plus à 1,25 × ma meilleure semaine des 6 dernières si je suis loin du plan depuis longtemps. Plancher : 2 h.
- **Nouvel objectif :** une adaptation acceptée réécrit tous les objectifs suivants. Le suivi repart de là, plus de comparaison avec l'ancien plan, et elle n'est pas proposée deux fois.
- **Garde-fou des blocs :** au plus 1,5 × ma plus grosse semaine faite sur les 4 dernières, jamais moins qu'une semaine de charge à ce niveau. Seul ce bloc change.
- **Jamais automatique :** toujours une proposition chiffrée, annulable.

## 7. La boucle de la semaine

- **Recommandée ou confirmée :**
  - **séance générée** : « recommandée » (bord pointillé, fond transparent, pastille « Recommandée · Confirmer ») ;
  - **une fois confirmée** (pastille, « Tout confirmer », bilan, ou dès que je la reporte ou l'échange) : carte pleine ;
  - **séance ajoutée à la main** : confirmée d'office.
- **Bilan de la semaine :** du **samedi au dimanche**, un bandeau « Confirme ta semaine du … » (et le lundi ou mardi si la semaine en cours n'est pas confirmée). Il affiche :
  - la semaine écoulée **par rapport à l'objectif** : heures d'endurance faites sur l'objectif du programme, verdict (*Objectif atteint* ≥ 95 %, *Presque* ≥ 80 %, *En dessous*), écart en minutes, vélo au global et autres disciplines (fait / prévu), sortie longue faite ou non face à celle prévue, semaine tenue ou non (§ 10), suivi du programme, taux de réalisation, séances non faites ;
  - le rythme réel et l'objectif de la semaine ;
  - des **propositions chiffrées**, chacune acceptable ou ignorable, avec le chiffre qui la justifie en gros et le seuil à côté ;
  - **les jours à Paris** de la semaine à planifier (7 cases à cocher, annulable), avec « Réajuster la semaine » si des séances ne collent plus ;
  - la semaine prévue, puis **« Confirmer la semaine »**.
- **Notification du dimanche à 19 h** (heure de Paris), comme dans Foulée :
  - « Bilan de la semaine · Base — 3h55 d'endurance sur 4h00 (98 %), dont 3h25 de vélo. Planifie ta semaine du 14 déc. : 4h30 prévues. » Un tap ouvre le bilan ;
  - **Web Push à charge vide** : la fonction planifiée (`push-weekly.mjs`, toutes les heures, n'agit que le dimanche à 19 h à Paris, une fois) envoie une notification sans contenu, signée VAPID ES256 avec WebCrypto ; les clés VAPID sont créées une fois et gardées dans Netlify Blobs ;
  - le **service worker écrit le texte** à partir de la base du téléphone (semaine en cours, objectif du programme, semaine suivante) : aucune donnée d'entraînement ne passe par le service de notification ;
  - abonnement, essai et désabonnement par `/api/push` (même accès que la sauvegarde) ; les abonnements expirés (404, 410) sont oubliés ;
  - activation dans Paramètres → Application → Notifications.
- **Objectif d'endurance de la semaine** (« X h d'endurance faites sur Y ») :
  - Y est l'**objectif fixé par le programme** pour la semaine ;
  - ajouter, déplacer ou supprimer des séances ne le change pas ;
  - il ne bouge que lors d'un recalcul du programme, ou quand je remplace un foot ou décale un bloc ;
  - même valeur partout : semaine, mois, bilan, image partagée.
- **Évaluation en haut de chaque semaine :**
  - **suivi du programme** sur les 4 dernières semaines terminées depuis la dernière adaptation : *Adapté* (nouvel objectif, rien à juger encore), *En retard* (< 75 %), *Dans le plan*, *En avance* (> 110 %) ;
  - si la règle d'adaptation le demande → « Adapter le programme (x h cette semaine) », annulable ; en avance → « Relever le pic à … et recalculer » ;
  - **ce qui ne colle plus** : séance un jour à Paris, autre chose qu'un foot le lundi ou le jeudi, foot manquant, intense à côté du foot, deux séances le même jour ;
  - **ligne « Foot : lun → repos, jeu · modifier »** : ouvre le choix foot / vélo / repos de chaque jour et, si le lundi suivant est férié, les jours du bloc ;
  - « Replanifier la semaine » montre un aperçu avant/après, puis « Appliquer » (annulable). Les séances faites ou ajoutées à la main sont gardées.

## 8. Écrans et gestes

**Vue Semaine** (écran principal) :
- **Bandeau objectif** en dégradé « sport » : compte à rebours **J-xx**, nom de l'épreuve, barre « faites / objectif cette semaine ».
- **3 tuiles de motivation :** jauge « % prêt », série de semaines tenues, niveau. Elles ouvrent « Ma progression ».
- **Fil des phases :** une case par semaine, colorée par phase. Plus basse pour une semaine allégée ou de voyage, plus haute pour un bloc. Un tap ouvre la semaine.
- **Bande des 7 jours** avec un point « P » pour Paris :
  - une semaine sans Paris : un tap pose 2 jours ;
  - ensuite, chaque tap ajoute ou retire un jour ;
  - « modifier » ouvre la semaine type et « Aucun jour ».
- **Résumé de la semaine :** endurance faite / objectif, barres par discipline (fait / prévu), % des séances.
  - **Le vélo compte au global** : une seule ligne « Vélo » = dehors + home-trainer, la barre faite en deux couleurs, et le détail « dehors X · home-trainer Y » quand les deux existent. Même règle dans l'image partagée et la notification (pas dans le calendrier du mois).
- **Liste par jour :** pastilles « aujourd'hui », « PARIS », « repos » ; « + » pour ajouter une séance type.
- **Cartes de séance :**
  - pictogramme SVG de la discipline, titre, étoile si clé, coche si faite ;
  - un seul bouton **« ⋯ »** qui ouvre toutes les actions : Fait, reporter (3 jours avant à une semaine après, jamais dans le passé), échanger, variante, annuler (bandeau « Annuler » 5 s), éditer ;
  - **séance faite :** le **réalisé d'abord, en vert et en gras** (durée · distance · D+ · puissance moyenne · provenance), puis le prévu en gris (« · prévu 1h30 ») ;
  - **foot et course à pied faits :** le réalisé seul ;
  - **séance récupérée à qui il manque une mesure** : pastille « À compléter » qui ouvre son débrief (§ 9).
- **Activité non prévue :** carte « non prévue » avec son réalisé.
- **Navigation :** une barre flottante de semaine (‹ dates ›) et une barre d'onglets Semaine / Mois / Paramètres.

**Animations** (150 à 250 ms, sans bibliothèque) :
- transitions d'écran du navigateur (View Transitions) entre onglets (fondu et légère montée) et d'une semaine ou d'un mois à l'autre (la page glisse dans le sens du geste) ; **glisser à gauche ou à droite** sur l'écran change de semaine ou de mois ;
- les groupes de jours apparaissent l'un après l'autre à l'ouverture ;
- une carte s'enfonce légèrement au toucher ; sur « Fait », la coche se dessine et la carte rebondit ;
- après un report ou un échange, la carte **glisse jusqu'à son nouveau jour** (et revient si on annule) ;
- les panneaux montent avec un léger rebond et se ferment **en les glissant vers le bas** (poignée, titre, ou contenu déjà en haut ; pas sur un geste horizontal) ;
- les heures défilent jusqu'à leur valeur et les barres se remplissent ;
- tout est coupé par le réglage « Vibrations et animations » et quand le téléphone demande de réduire les animations.

**Objectif de rapidité :** créer, reporter, échanger, annuler, « fait comme prévu » ou changer de variante en **2 taps** ; confirmer une séance en 1 tap.

**Vue Mois :**
- deux affichages :
  - **Séances** : un point par séance, plein si faite, rouge si non faite ;
  - **Disciplines** : un rond par discipline, ronds imbriqués si plusieurs, la plus longue à l'extérieur, légende en dessous ;
- chaque ligne prend la teinte de sa phase ;
- liste des semaines : phase, type, endurance faite / objectif, confirmation ;
- carte du jalon de 6 h.

**Fiche séance** (panneau plein écran) :
- déroulé par blocs avec les cibles en W et en FC ;
- réalisé complet (FC, puissance, RPE, notes), saisie et édition du réalisé ;
- sous le réalisé, **l'analyse de la séance** (§ 9, débrief) et « Compléter les mesures » s'il en manque.

**Paramètres**, par rubriques, chacune dans son panneau :
- **Entraînement** : Programme, Disponibilités, Objectif ;
- **Profil** : Profil et zones, Séances types ;
- **Connexions** : intervals.icu ;
- **Données et application** : Sauvegarde, Application (thème, animations, notifications, installation).

## 9. Le réalisé : saisie et intervals.icu

**Saisie manuelle :**
- « Fait » sur une séance crée le réalisé à partir du prévu, modifiable ensuite (durée, distance, RPE, notes).
- Je peux aussi ajouter une activité non prévue.

**intervals.icu** reçoit les activités de la Suunto et de Rouvy (Strava ne transmet pas ses activités à l'API d'intervals.icu : ne pas en dépendre).

- **Serveur** (fonction Netlify `/api/intervals`) :
  - lit `GET https://intervals.icu/api/v1/athlete/{id}/activities?oldest=…&newest=…` en authentification Basic (utilisateur `API_KEY`, mot de passe la clé) ;
  - garde un **relevé** dans Netlify Blobs, avec seulement les champs utiles : id, `start_date_local`, `start_date`, type, name, `moving_time`, `elapsed_time`, distance, `total_elevation_gain`, `average_heartrate`, `icu_average_watts`, `icu_ignore_power`, trainer, `icu_rpe`, source, `oauth_client_name`, `device_name` ;
  - premier relevé : tout l'historique depuis 8 semaines avant le plan ;
  - ensuite : relit les 21 derniers jours (suppressions comprises), garde le plus ancien.
- **Récupération planifiée chaque jour à 14 h et 23 h, heure de Paris :**
  - Netlify planifie en UTC : la fonction tourne toutes les heures et n'agit qu'à 14 h et 23 h à Paris ;
  - ça suit seul le passage heure d'été / heure d'hiver.
- **Téléphone :**
  - récupère le relevé à l'ouverture, au retour dans l'appli et toutes les 15 min tant qu'elle est ouverte ;
  - bouton « Récupérer maintenant » ;
  - l'accès au relevé est protégé par la phrase secrète de la sauvegarde.
- **Règles d'intégration, dans l'ordre :**
  1. une activité **Rouvy** qui recouvre (même jour, heures qui se chevauchent) une activité **Suunto** : seule la Rouvy est gardée, complétée par les mesures de la montre qui lui manquent (FC surtout) ;
  2. une activité Rouvy seule est gardée et **remplace** le réalisé saisi dans Ascèse (même jour, même discipline) ;
  3. une activité Suunto seule est gardée et le remplace aussi ;
  4. un réalisé saisi dans Ascèse sans activité correspondante est **conservé**.
- **Reconnaître Rouvy :** il n'a pas de source dédiée (il arrive comme appli connectée `OAUTH_CLIENT`). On le reconnaît à `oauth_client_name`, `device_name` ou au titre qui commence par « Rouvy ».
- **Priorité en cas de recouvrement :** une activité complète passe avant un résumé, puis Rouvy > Suunto > autres > Strava.
- **Discipline :**
  - d'abord le **titre** (« Football » → foot ; « Rouvy », « Zwift », « HT » → home-trainer ; « gravel », « vélo », « route », « VTT » → gravel ; « footing », « course » → course ; « natation », « piscine » → natation ; « enduro », « moto » → enduro) ;
  - puis le type (`VirtualRide` → home-trainer), puis l'indicateur home-trainer ;
  - le reste est ignoré et listé avec la raison.
- **Rattachement au plan :**
  - même jour, même discipline, sans regarder la durée : une sortie prévue dehors et faite sur Rouvy valide la séance, qui passe à « faite » ;
  - sinon l'activité apparaît « non prévue ».
- **Puissance moyenne :** `icu_average_watts` calculée par intervals.icu depuis le fichier Rouvy, ignorée si `icu_ignore_power`.
- **Sûreté :**
  - une saisie remplacée est **archivée** ; son RPE et ses notes passent sur l'activité ;
  - une activité supprimée chez intervals.icu est retirée et la saisie archivée revient ;
  - jamais d'import en double, une activité est mise à jour si elle a changé ;
  - « Désactiver et rétablir mes saisies » remet tout comme avant ;
  - une sauvegarde en ligne est faite juste avant le premier import ;
  - un rapport affiche les activités lues, les doublons écartés, les nouvelles, les saisies remplacées, celles rattachées au plan et les ignorées (avec la raison).
- **Variables Netlify :** `INTERVALS_API_KEY`, `INTERVALS_ATHLETE_ID`. L'écran de l'appli indique ce qui manque et les étapes de mise en place.

**Débrief après chaque séance récupérée** (`src/engine/debrief.ts`, seuils dans `CONFIG.debrief`) :
- **Durée** faite / prévue : complète (≥ 90 %), un peu courte (≥ 75 %), écourtée, plus longue (> 120 %).
- **Intensité :**
  - home-trainer : puissance moyenne face à la **moyenne visée par les blocs** (milieu de chaque plage % FTP pondéré par la durée, récupérations à 50 %) ; au-dessus de 108 % → plus dur que prévu ; sous 88 % pour une séance clé → en dessous des cibles ; une endurance au-dessus de la Z2 est signalée ;
  - dehors et course : FC moyenne face à la zone visée (une seule zone) ou à la **FC attendue sur l'ensemble des blocs** (séance qui mélange des zones, récupérations en Z1), avec une marge ;
  - foot, enduro, natation : durée et effort perçu seulement.
- **Verdict** Conforme / À surveiller / Écart / À compléter, avec une phrase courte (« Séance écourtée. »).
- **Mesures manquantes demandées :** watts et FC au home-trainer, FC dehors et en course, et l'effort perçu. La pastille « À compléter » reste jusqu'à ce que le débrief soit regardé.
- **Mes saisies restent :** les mesures entrées à la main sont gardées aux récupérations suivantes tant qu'intervals.icu n'en fournit pas ; une saisie remplacée passe sa FC et ses watts (avec son RPE et ses notes) à l'activité récupérée.
- **Où :** bandeau « Débrief » après une récupération ; fiche « Débrief » (une carte par séance nouvelle) ; analyse dans la fiche séance.
- **Notification « Séance récupérée »** après la récupération de 14 h ou 23 h quand une séance est nouvelle (option activée par défaut) ; un tap récupère le relevé et ouvre son débrief. Le service worker demande seulement au serveur la nature de la dernière notification (`/api/push?action=last` : « bilan » ou « séance » et l'heure, sans donnée d'entraînement) ; hors ligne, il devine (dimanche soir = bilan).

## 10. Motivation

Principe : récompenser la **régularité et les bonnes décisions**, jamais le volume en plus du plan. Toutes les valeurs sont dans `CONFIG.gamification`.

- **« Prêt pour le Desertus (… %) » :** ce qui a réellement été fait, comparé à ce que l'épreuve demande. 100 points en 5 composantes :
  - rythme réel (25, cible 8 h/semaine) ;
  - plus longue sortie (20, cible 6 h) ;
  - jours enchaînés avec 2 h de vélo ou plus (15, cible 3) ;
  - spécifique (15 : sortie chargée, sortie de nuit, 1 500 m de D+ sur une sortie) ;
  - régularité (25 : semaines tenues).

  La composante où il reste le plus de points est mise en avant avec sa prochaine marche.
- **Semaines tenues :**
  - **charge ou bloc :** séances clés faites (ou laissées tombées proprement) et au moins 60 % des heures prévues ;
  - **allégée ou affûtage :** entre 40 et 110 % du prévu (respecter le repos compte) ;
  - **voyage :** tenu avec une sortie ;
  - **un joker par mois** sauve une semaine difficile ;
  - affichage : série en cours, record, ce qu'il reste pour tenir la semaine.
- **Niveaux :**
  - points = minutes × effort perçu (RPE de l'activité, sinon de la séance, sinon par sport : gravel 4, course 5, natation 4, foot 7, enduro 6) ;
  - **plafonnés chaque semaine à la charge prévue**, +150 par semaine tenue ;
  - paliers : Novice → Pèlerin (6 000) → Nomade (18 000) → Méhariste (33 000) → Ascète du désert (46 500) → **Finisher** (une sortie vélo pendant l'épreuve).
- **Petits plaisirs :**
  - vibration, éclat discret et coche qui se dessine sur « Fait » ;
  - carte animée pour une semaine tenue ou un niveau atteint (fêtés une seule fois) ;
  - image de la semaine à partager (menu de partage Android) ;
  - désactivable ; pas d'animation si le téléphone demande moins de mouvements.

## 11. Sauvegarde en ligne

- **Chiffrement sur le téléphone :** AES-GCM 256, clé dérivée de ma phrase secrète par PBKDF2. Netlify ne stocke que du chiffré, dans Netlify Blobs (fonction `backup.mjs`).
- **Envoi automatique :** à l'ouverture, toutes les 2 minutes s'il y a du nouveau, et en quittant l'appli. 30 versions quotidiennes, restauration de n'importe laquelle.
- **Contenu :** programme, séances, réalisé, séances types, objectif, paramètres. Pas les jetons de connexion ni la phrase secrète.
- **Authentification aux fonctions :** en-tête `x-ascese-auth` = SHA-256 de `ascese-auth:<phrase>`, comparé à la variable Netlify `ASCESE_BACKUP_KEY`.
- **Nouveau téléphone :** je saisis la même phrase, la dernière sauvegarde est proposée.
- **Export et import :** aussi en fichier JSON `ascese-AAAA-MM-JJ.json`.

## 12. Identité visuelle

- **Nom :** **Ascèse** (*discipline que l'on s'impose, exercice régulier pour progresser*). Mot-symbole en capitales italiques extra-grasses, espacées, en dégradé sport, en haut à droite.
- **Logo « sticker crème » :** une **ligne orange épaisse** qui monte, culmine, redescend et finit en **vague** (profil d'élévation → mer), un **soleil jaune**, contour encre bleu nuit et **ombre portée dure**, sur fond **crème** (#fff6e5), coins arrondis d'icône d'app.
  - Couleurs : orange #f04a12, soleil #ffd23f, encre #0b1220.
  - Décliné en favicon, icônes PWA (dont maskable, zone de sécurité ~80 %) et image de partage.
- **Couleurs « sport » :**
  - dégradé orange → rouge (#f04a12 → #e01e4f) pour l'action principale, l'onglet actif et le bandeau objectif ;
  - barre de navigation bleu nuit (#0b1220) ;
  - texte d'accent au contraste ≥ 4,5:1.
- **Phases :** base #5f97d3, développement #f5a524, spécifique #f0541c, affûtage #22b36b, avec des teintes douces pour les fonds.
- **Disciplines :** gravel #f07a2a, home-trainer #7b4fd6, course #1f9e4a, natation #1c86e0, foot #d43f86, enduro gris #8a8780.
  - Palette vérifiée pour rester distinguable en clair et en sombre.
  - Pictogrammes **SVG au trait** sur pastille teintée, pas d'emojis.
- **Thème :** Automatique (suit le téléphone) / Jour / Nuit.
- **Style général :** cartes arrondies à ombre douce, chiffres en Outfit tabulaires, beaucoup d'air, une seule action visible par carte.

## 13. Livraison par phases

1. **Phase 0, socle :**
   - PWA, base locale, modèle de données, bibliothèque de séances types ;
   - vues Semaine et Mois, saisie manuelle, gestes rapides avec annulation ;
   - export et import JSON.
2. **Phase 1, programme :**
   - générateur (phases, semaines, contenu des séances), règles R1–R10 ;
   - recommandée / confirmée, bilan du week-end, évaluation retard / avance, replanification ;
   - jours à Paris et foot, jalon de 6 h.
3. **Phase 2, réalisé automatique :** intervals.icu (Suunto + Rouvy), récupération à 14 h et 23 h, règles d'intégration, archive.
4. **Phase 3, confort :** motivation, sauvegarde en ligne chiffrée, thème, identité visuelle.
5. **Phase 4, suivi :** vélo au global dans le récap, notification du dimanche et bilan face à l'objectif, débrief après chaque séance récupérée (et sa notification), animations.
6. **Ensuite (non fait) :**
   - export des séances home-trainer vers Rouvy (`.zwo` / `.mrc`) ;
   - import manuel FIT/GPX ;
   - bascule course ↔ natation selon la météo (Open-Meteo : pluie > 1 mm, vent > 40 km/h ou < 0 °C, vérifiée la veille à 20 h) ;
   - charge sRPE.

## 14. Pièges connus (à éviter d'emblée)

- **Base IndexedDB :** ne jamais renommer la base ni modifier un index existant ; ajouter des tables par une nouvelle version et tester la montée de version avec des données.
- **Fonctions Netlify :** les tests vont dans `netlify/tests/`, sinon ils sont déployés comme fonctions.
- **Fonctions planifiées :** elles tournent en UTC ; vérifier l'heure de Paris dans la fonction plutôt que dans le cron.
- **Strava :** l'API Strava directe a été abandonnée, et intervals.icu ne relaie pas Strava. Passer par intervals.icu pour la montre et Rouvy.
- **Objectif de la semaine :** il doit venir du programme (WeekPlan), pas de la somme des séances planifiées.
- **Fuseau :** une activité arrive avec une heure locale sans fuseau ; comparer les recouvrements dans un même repère.
- **Notifications :** envoyer une charge vide (pas de chiffrement de contenu à gérer) et laisser le service worker écrire le texte ; les fonctions planifiées ne tournent que sur le déploiement de production.
- **Cycle d'imports :** `review.ts` ne doit pas importer `gamification.ts` (qui l'importe) ; l'analyse du bilan vit dans `weekly.ts`.
- **View Transitions :** ne poser les noms de transition (cartes, page) que pendant la transition, sinon une semaine qui glisse se défait en cartes qui se fondent ; nommer aussi l'en-tête et la barre du bas pour qu'ils restent au-dessus.

## 15. Critères d'acceptation

- **Génération :** en un tap, toutes les semaines, avec des contraintes vérifiées par les tests (foot, Paris, R7, R8, plafonds, allégées, affûtage).
- **Gestes :** chaque geste courant se fait en 2 taps au plus, avec annulation.
- **Réalisé automatique :** une séance faite sur Rouvy ou avec la Suunto apparaît d'elle-même après 14 h ou 23 h, rattachée à la bonne séance, sans doublon, avec son débrief et la demande des mesures manquantes.
- **Notifications :** le dimanche à 19 h, le bilan avec les heures de la semaine face à l'objectif ; un tap ouvre le bilan.
- **Données :** mises à jour de l'appli et de la base sans perte de données (test de migration) ; restauration depuis la sauvegarde sur un autre téléphone.
- **Qualité :** tests verts, build sans erreur TypeScript, rendu vérifié à 400 px en clair et en sombre.
