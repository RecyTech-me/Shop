# Sélecteurs RecyTech

Pour les prochains écrans, utiliser un élément HTML select à choix unique dans un label ou avec aria-label. Le composant commun applique le style du sélecteur de catégories du stock, y compris aux champs créés après le chargement. Les navigateurs sans prise en charge de Popover conservent le sélecteur natif.

Les options, la valeur, les champs obligatoires et la désactivation restent gérés par le select. Après une modification de valeur par script, émettre un événement change. Pour retrouver un champ dans une ligne, utiliser querySelector('select'). Le composant entoure le champ d’un conteneur.

Les pictogrammes disponibles avec data-icon sont grid, list, sort et pay. Réserver data-filter aux filtres dont la première option rétablit la vue complète. Les actions sans valeur sélectionnée, les boutons radio et les choix de configuration visibles restent des contrôles distincts.

Modifier select.css ou select.js ici. Depuis design, reconstruire dans l’ordre avec `for d in cart checkout tracking admin; do (cd "$d" && node build.cjs) || exit; done`. La première étape intègre les sources partagées aux quatre pages du catalogue. Pour tester avec Playwright et Chromium, lancer `node shared/test-select.cjs`.
