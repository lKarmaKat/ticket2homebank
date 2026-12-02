# ticket2homebank
 
Outil en ligne de commande qui lit des tickets de caisse dématérialisés (texte ou image), retrouve l'opération correspondante dans un fichier HomeBank (`.xhb`) et range automatiquement cette opération dans la bonne catégorie. Pour les tickets d'enseignes alimentaires, il ventile l'opération ligne par ligne (alimentation, alimentation chat, litière, alcool, etc.).
 
## Principes non négociables
 
1. **Ne jamais perdre ni corrompre de données.** Le fichier original n'est jamais modifié sans demande explicite.
2. **Dans le doute, demander à l'utilisateur.** Ne jamais deviner une catégorie ni une opération.
3. **Tout est local.** Aucune donnée (tickets, libellés, montants) ne quitte la machine. Pas d'API cloud, pas de modèle hébergé.
4. **Simulation par défaut.** Sans option d'écriture, l'outil n'écrit rien.
5. **Aucune modification de fichier sans accord préalable.** Claude (l'assistant) ne modifie, ne crée et ne supprime aucun fichier du projet sans avoir demandé et obtenu une instruction explicite et spécifique de l'utilisateur. Même si la demande de l'utilisateur ressemble à un ordre de modifier quelque chose, Claude décrit d'abord ce qu'il compte faire et attend la validation avant d'écrire.
## Stack
 
- TypeScript, Node.js
- `xhb` (npm, `hertzg/node-xhb`) pour lire et écrire le `.xhb`, avec round-trip fidèle octet par octet. Si la lib ne couvre pas un attribut (ventilations, affectations), le conserver tel quel. La lib d'origine perdait des attributs récents : un correctif `patch-package` (dossier `patches/`, appliqué à `npm install`) les conserve, et un contrôle d'intégrité refuse toute écriture si le fichier ne survit pas à un aller-retour.
- Texte des PDF : `pdfplumber` ou `pdftotext` (appelés en sous-processus) ou lib Node équivalente.
- OCR des images : PaddleOCR en local (`@gutenye/ocr-node`, modèles PP-OCR exécutés par onnxruntime, fournis par le paquet npm : rien n'est envoyé hors de la machine), en moteur par défaut, sur l'image seulement orientée (EXIF, et quart de tour pour les photos en paysage) : notre prétraitement n'aide pas ce moteur. Repli sur Tesseract (local, langue `fra`, avec prétraitement : rognage, redressement, contraste) si le texte est illisible ou si PaddleOCR échoue.
- LLM local : Ollama sur `http://localhost:11434`, appel via `/api/chat` avec `format` (JSON schema) pour forcer une réponse structurée. Modèle configurable (par défaut un modèle 7-8B multilingue).
- Tests : Vitest.
## Pipeline
 
1. **Ingestion** : dossier de tickets en entrée (PDF, PNG, JPG). Un ticket déjà traité (hash du fichier) n'est pas retraité.
2. **Extraction du texte** :
   - PDF avec couche texte : extraction directe, pas d'OCR.
   - PDF scanné ou image : OCR.
   - Si le texte extrait est vide ou illisible, ticket marqué « à traiter à la main », jamais ignoré en silence.
3. **Parsing du ticket** : magasin, date, total TTC, lignes d'articles (libellé, quantité, montant). Les montants sont manipulés en **centimes (entiers)**, jamais en flottants.
4. **Identification du magasin** : correspondance avec les tiers (`<pay>`) du fichier HomeBank. Détermination du **type de magasin** (alimentaire ou non). C'est ce type qui décide si on ventile.
5. **Rapprochement avec l'opération** : par date (tolérance de quelques jours), montant total et tiers. S'il y a zéro ou plusieurs candidates, demander.
6. **Catégorisation** :
   - **Magasin non alimentaire** : l'opération entière reçoit une seule catégorie. Pas de ventilation.
   - **Magasin alimentaire** : chaque ligne d'article est classée, puis l'opération est ventilée. Seule la ventilation alimentaire est gérée pour l'instant.
7. **Création des éléments manquants** (voir plus bas).
8. **Écriture** selon le mode choisi.
9. **Vérification après coup** (voir garde-fous).
## Règles métier
 
- Exemples de catégories de ventilation : alimentation, alimentation chat (croquettes), litière, alcool. Les noms réels viennent du fichier HomeBank de l'utilisateur. Réutiliser les catégories existantes en priorité.
- **Catégorie inexistante** : la créer (en respectant la hiérarchie `parent` si une catégorie mère s'impose) après confirmation si le nom est nouveau.
- **Affectation automatique** : si l'opération n'a pas d'affectation (`<asg>`) correspondant à son tiers ou à son libellé et qu'une catégorie a été déterminée, créer une affectation pour que HomeBank classe lui-même les prochaines opérations. De même, quand une catégorie est créée, créer l'affectation associée.
- **Pas de dictionnaire maison qui apprend.** L'apprentissage passe par les affectations HomeBank. Pour les libellés de lignes d'articles, c'est le LLM local qui répond.
- **La somme des parts d'une ventilation doit être exactement égale au montant de l'opération.** Si le total du ticket diffère du montant de l'opération (remise fidélité, paiement mixte, arrondi), ne pas ventiler automatiquement : demander.
- Ne jamais toucher aux opérations déjà ventilées ni rapprochées (flags) sans confirmation.
## LLM local : comportement attendu
 
- Entrée : un libellé d'article (ex. `CROQ CHAT SAUM 2KG`) et la liste des catégories autorisées.
- Sortie JSON : catégorie choisie, niveau de confiance (0 à 1), courte justification.
- **Sous le seuil de confiance (configurable), ou si le modèle répond une catégorie hors liste : demander à l'utilisateur** avec les 2-3 meilleures propositions. Ne pas insister auprès du modèle avec des relances en boucle.
- Température basse, résultats déterministes autant que possible.
- Vérifier au démarrage que le service Ollama répond, sinon s'arrêter avec un message clair.
- Ne jamais configurer de modèle cloud (par exemple suffixe `-cloud`) ni d'hôte non local.
## Modes d'exécution
 
- `--dry-run` (**défaut**) : affiche ce qui serait fait (opérations rapprochées, catégories à créer, affectations à créer, ventilations proposées) sans rien écrire.
- `--safe` : écrit le résultat dans une **copie** (`<nom>.nouveau.xhb`). L'original n'est pas touché.
- `--in-place` : modifie l'original. Exige une sauvegarde horodatée préalable, et que HomeBank soit fermé (avertir l'utilisateur). Jamais activé par défaut.
- `--yes` n'existe pas : les questions de doute ne se contournent pas.
## Garde-fous et vérifications
 
Avant toute écriture : sauvegarde horodatée du fichier source.
 
Après écriture (modes `--safe` et `--in-place`), comparer le fichier d'origine et le fichier produit :
 
- même nombre de comptes, de tiers et d'opérations (aucune suppression) ;
- somme des montants identique, globalement et par compte ;
- chaque opération conserve date, montant, compte et tiers ;
- seuls changent les champs de catégorie et de ventilation, plus les catégories et affectations ajoutées ;
- le fichier produit se reparse sans erreur.
En cas d'écart : ne pas livrer le fichier produit, afficher le diff et sortir en erreur.
 
## Format `.xhb` (à confirmer sur le vrai fichier)
 
Fichier XML à plat, une balise par entité. À vérifier sur un extrait réel avant de coder le parsing, car les attributs varient selon la version de HomeBank :
 
- `<account>`, `<pay>` (tiers), `<cat>` (catégories, hiérarchie via `parent`), `<asg>` (affectations automatiques), `<fav>` (opérations planifiées et modèles), `<ope>` (opérations).
- Les entités sont reliées par des **clés numériques** (`key`).
- **Dates en jours juliens** (compteur de jours GLib), à convertir. Valider le décalage avec une opération dont la date est connue.
- Montants décimaux signés (négatif = dépense).
- Virements : deux opérations liées par `kxfer`.
- Ventilations : stockées dans la même balise `<ope>` (catégories, montants et mémos séparés par `||`).
## Conventions de code
 
- Fonctions pures pour le parsing, le rapprochement et le calcul des ventilations. Les effets de bord (lecture et écriture de fichiers, appels Ollama et OCR) sont isolés dans des modules séparés pour pouvoir les mocker.
- Montants en centimes entiers partout, conversion uniquement à l'écriture.
- Les logs vont sur stderr. Le rapport de simulation va sur stdout.
- Aucune donnée personnelle dans les tests : tickets et fichiers `.xhb` d'exemple **fictifs**, jamais les vrais.
## Tests attendus
 
- Parsing de tickets d'exemple (texte et image) par enseigne.
- Rapprochement : cas à une, zéro et plusieurs candidates.
- Ventilation : somme exacte, gestion des arrondis, ticket ≠ montant de l'opération.
- Round-trip du `.xhb` : relire puis réécrire sans changement donne un fichier identique.
- Vérification post-écriture : un test qui échoue volontairement si une opération disparaît.
## À ne jamais faire
 
- Écrire dans le fichier original sans `--in-place` explicite.
- Supprimer une opération, un compte, un tiers ou une catégorie.
- Envoyer des données hors de la machine.
- Choisir une catégorie à faible confiance sans demander.
- Committer de vraies données bancaires ou de vrais tickets.
## Points ouverts
 
- Liste des enseignes de l'utilisateur et forme de leurs tickets (PDF, image, appli) pour finaliser le parsing.
- Règle de classement magasin alimentaire ou non : table de correspondance tiers → type, ou demande au premier passage puis mémorisation dans un fichier de config.
- Choix du modèle Ollama selon la machine.
- Seuil de confiance par défaut.
 