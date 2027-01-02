// App-owned public-preview messages, using the Registry SDK already vendored in shared.
// Titles, SKUs, artwork, status and original inventory metadata remain canonical.
import {resolveLocale,createTranslator} from '../../../shared/domislink-sdk/locales.mjs'
import {auditLocaleBundles} from '../../../shared/domislink-sdk/locale-bundles.mjs'
export const LAUNCH_LOCALES=Object.freeze(['en','fr','es'])
export const LAUNCH_LANGUAGE_NAMES=Object.freeze({en:'English',fr:'Français',es:'Español'})
export const LAUNCH_LOCALE_KEY='domislink.webstore.public-locale.v1'
export const launchMessages={
 "en": {
  "liteMode": "Lite Mode",
  "shareComparison": "Share this comparison",
  "closeShare": "Close sharing tools",
  "shareHeading": "Invite someone to explore these packs",
  "shareIntro": "Share only the selected public previews. No personal information, tracking code, price quote or purchase is included.",
  "shareLinkLabel": "Shareable comparison link",
  "copyShareLink": "Copy comparison link",
  "nativeShare": "Share using this device",
  "shareCopied": "Comparison link copied.",
  "shareManual": "Select and copy the link, or scan the QR code.",
  "sharePrepared": "Sharing handoff completed on this device; delivery is not confirmed.",
  "shareCancelled": "Sharing cancelled.",
  "shareQr": "QR code for this public comparison",
  "openShare": "Open comparison link",
  "shareMessageLabel": "Public message draft",
  "shareMessage": "Explore these DomisLink Webstore business-pack previews. These packs are unpublished and not for sale.",
  "shareConsent": "I will share this message only with someone who asked for or consented to it.",
  "shareWhatsApp": "Open WhatsApp draft (choose recipient and send yourself)",
  "qrAttribution": "QR library attribution",
  "sharedOpened": "Shared comparison loaded for this visit; it does not replace your saved shortlist unless you edit it.",
  "invalidSharedComparison": "This comparison link is invalid. Browse or choose your own packs.",
  "marketplace": "DomisLink Digital Marketplace",
  "previewNotice": "Preview catalog — purchases unavailable",
  "install": "Install app",
  "navigation": "Main navigation",
  "published": "Published products",
  "launch": "Unpublished launch collection",
  "merchants": "For merchants",
  "account": "Buyer / merchant account",
  "heroMain": "Digital products",
  "heroFor": "for",
  "heroBusiness": "business.",
  "heroIntro": "Browse independently approved merchant products and preview the first completed DomisLink business packs. Availability, prices and checkout are established only through approved services.",
  "browsePublished": "Browse published products",
  "completedVisual": "Completed DomisLink launch collection",
  "businessEssentials": "Business essentials",
  "launchPreview": "Launch collection preview",
  "tagInvoice": "Invoice & receipt",
  "tagBookkeeping": "Bookkeeping",
  "tagPlan": "Business plan",
  "tagStock": "Stock control",
  "tagMarketing": "Marketing",
  "tagChurch": "Church administration",
  "launchEyebrow": "DOMISLINK LAUNCH COLLECTION",
  "completed": "Completed packs,",
  "notPublished": "not yet published.",
  "launchIntro": "{count} real digital product packs have been built and checked locally. This preview does not display prices; release approval and hosted protected delivery remain pending. This collection is not live stock and cannot be purchased or downloaded.",
  "language": "Preview language",
  "languageScope": "Language applies to this page and the public launch preview. The published-product and account interfaces remain in English. Official product titles and SKUs are preserved; translated descriptions do not indicate the language of the actual files.",
  "languageSaved": "Language saved only in this browser.",
  "languageTab": "Language changed for this visit only; browser storage is unavailable.",
  "search": "Search launch collection",
  "placeholder": "Find a pack or SKU…",
  "searchHint": "Search by official name, SKU or description in your selected language.",
  "filter": "Filter launch collection",
  "browseBy": "BROWSE BY",
  "sidebarNote": "Unpublished preview only. No prices, stock counts, cart, payment or file links are exposed.",
  "compareLink": "Compare selected packs ({count}/{limit})",
  "packOne": "{count} launch pack",
  "packMany": "{count} launch packs",
  "preview": "PREVIEW",
  "unpublished": "UNPUBLISHED",
  "notForSale": "Not for sale",
  "removeComparison": "Remove from comparison",
  "addComparison": "Add to comparison",
  "copyPreview": "Copy preview link",
  "copyPreviewFor": "Copy preview link for {name}",
  "noMatch": "No matching packs.",
  "showAll": "Show all packs",
  "shortlist": "YOUR SHORTLIST",
  "compareTitle": "Compare launch packs.",
  "compareIntro": "Compare up to {limit} completed but unpublished packs by their use, category and file format. Selection is stored only in this browser when storage is available. No purchase, price, entitlement or download is created.",
  "previewFor": "Public preview link for {sku}",
  "dismiss": "Dismiss link",
  "badge": "UNPUBLISHED · NOT FOR SALE",
  "sku": "SKU",
  "category": "Category",
  "format": "Format",
  "contents": "What it contains",
  "removeMark": "Remove {mark}",
  "copySummary": "Copy comparison summary",
  "hideSummary": "Hide summary",
  "showSummary": "Show summary",
  "clearShortlist": "Clear shortlist",
  "summaryLabel": "Comparison text (public metadata only)",
  "noneSelected": "No packs selected.",
  "browseLaunch": "Browse the launch collection.",
  "merchantEyebrow": "MERCHANTS AND SALES AGENTS",
  "buildYour": "Build your",
  "storefront": "storefront.",
  "merchantIntro": "Use your DomisLink account to manage merchant drafts or apply for an agent storefront, when those features are enabled.",
  "accountAccess": "Account access",
  "footer": "DomisLink Webstore · Digital marketplace preview",
  "ecosystem": "DomisLink ecosystem ↗",
  "unknown": "Unknown pack.",
  "limitNotice": "Compare up to 3 packs. Remove one first.",
  "comparisonSaved": "Comparison shortlist updated on this device.",
  "comparisonTab": "Comparison updated for this visit; browser storage is unavailable.",
  "comparisonCleared": "Comparison shortlist cleared.",
  "comparisonClearedTab": "Comparison cleared for this visit.",
  "previewCopied": "Public pack preview link copied. The pack is not for sale.",
  "previewCopyFallback": "Select and copy the public pack link below. The pack is not for sale.",
  "summaryCopied": "Unpublished comparison copied. This is not a purchase or price quote.",
  "summaryCopyFallback": "Select and copy the comparison text below.",
  "installMenu": "Use your browser menu to install or add Webstore to your home screen, if supported.",
  "installUnavailable": "Installation is unavailable in this browser right now.",
  "summaryTitle": "DomisLink Webstore — launch pack comparison",
  "summaryDisclaimer": "UNPUBLISHED PREVIEW ONLY — not for sale. This is not an order, price quote, stock record or download entitlement.",
  "summaryContents": "Contents",
  "summaryPreview": "Public preview",
  "skip": "Skip to launch previews",
  "quickNav": "Quick navigation",
  "offlineTitle": "You’re offline",
  "offlineReconnect": "Reconnect to browse the live Store. Account details, purchases and downloads are never available from the offline cache.",
  "tryAgain": "Try again",
  "offlineIntro": "These are public preview descriptions saved with the app. They do not show live availability, prices or stock. Nothing can be bought or downloaded offline.",
  "offlineScope": "Official product titles and SKUs are preserved. Translated descriptions do not indicate the language of actual product files.",
  "offlineFoot": "DomisLink Webstore · Offline public preview only",
  "offlineLoaded": "You can search and compare launch previews on this loaded page without internet. Offline reload shows saved public previews only.",
  "categories": {
   "All": "All",
   "Finance": "Finance",
   "Planning": "Planning",
   "Operations": "Operations",
   "Marketing": "Marketing",
   "Administration": "Administration"
  },
  "packs": {
   "DL-BIZ-INV-017": {
    "description": "Four editable XLSX templates: blank and worked invoice and receipt examples, automatic totals and payment balances, and a quick-start guide.",
    "format": "4 editable XLSX files + guide"
   },
   "DL-BIZ-BK-015": {
    "description": "Blank and fictional-example XLSX workbooks with a 300-entry register, 12 monthly totals, account reconciliation and quick-start instructions.",
    "format": "2 editable XLSX workbooks + guide"
   },
   "DL-BIZ-BP-016": {
    "description": "Editable four-page DOCX template with financial assumptions, business canvas, marketing actions and writing guidance.",
    "format": "Editable DOCX"
   },
   "DL-BIZ-INVST-037": {
    "description": "Blank XLSX workbook for 60 SKUs and 300 stock movements, with reorder checks, stock-count reconciliation, exercises and a quick-start guide.",
    "format": "Editable XLSX + exercises"
   },
   "DL-CRE-ADS-018": {
    "description": "A digital template pack for planning and preparing social media advertisements.",
    "format": "Digital template pack"
   },
   "DL-CH-ADM-019": {
    "description": "A church administration toolkit for organizing the recurring work of a ministry.",
    "format": "Digital toolkit"
   },
   "DL-BIZ-CUST-038": {
    "description": "A starter kit for organizing customer relationships and follow-up tasks.",
    "format": "Digital starter kit"
   },
   "DL-BIZ-CASH-039": {
    "description": "A planner for organizing cash inflows, outflows and budgets.",
    "format": "Digital planner"
   },
   "DL-BIZ-MKT-059": {
    "description": "A starter kit to help merchants prepare and organize their marketplace activity.",
    "format": "Digital starter kit"
   }
  }
 },
 "fr": {
  "liteMode": "Mode léger",
  "shareComparison": "Partager cette comparaison",
  "closeShare": "Fermer les outils de partage",
  "shareHeading": "Inviter quelqu’un à découvrir ces packs",
  "shareIntro": "Partagez uniquement les aperçus publics sélectionnés. Aucune donnée personnelle, aucun code de suivi, devis ou achat.",
  "shareLinkLabel": "Lien de comparaison à partager",
  "copyShareLink": "Copier le lien de comparaison",
  "nativeShare": "Partager depuis cet appareil",
  "shareCopied": "Lien de comparaison copié.",
  "shareManual": "Sélectionnez et copiez le lien ou scannez le code QR.",
  "sharePrepared": "Partage transmis à cet appareil ; la livraison n’est pas confirmée.",
  "shareCancelled": "Partage annulé.",
  "shareQr": "Code QR de cette comparaison publique",
  "openShare": "Ouvrir le lien de comparaison",
  "shareMessageLabel": "Brouillon de message public",
  "shareMessage": "Découvrez ces aperçus de packs professionnels DomisLink Webstore. Ces packs ne sont pas publiés et ne sont pas à vendre.",
  "shareConsent": "Je partagerai ce message uniquement avec une personne qui l’a demandé ou qui a donné son consentement.",
  "shareWhatsApp": "Ouvrir le brouillon WhatsApp (choisissez le destinataire et envoyez-le vous-même)",
  "qrAttribution": "Attribution de la bibliothèque QR",
  "sharedOpened": "Comparaison partagée chargée pour cette visite ; votre sélection enregistrée reste inchangée tant que vous ne la modifiez pas.",
  "invalidSharedComparison": "Ce lien de comparaison est invalide. Parcourez ou choisissez vos propres packs.",
  "marketplace": "Marché numérique DomisLink",
  "previewNotice": "Catalogue en aperçu — achats indisponibles",
  "install": "Installer l’application",
  "navigation": "Navigation principale",
  "published": "Produits publiés",
  "launch": "Collection de lancement non publiée",
  "merchants": "Pour les vendeurs",
  "account": "Compte acheteur / vendeur",
  "heroMain": "Produits numériques",
  "heroFor": "pour",
  "heroBusiness": "les entreprises.",
  "heroIntro": "Découvrez des produits de vendeurs approuvés indépendamment et les premiers packs DomisLink terminés. La disponibilité, les prix et les achats dépendent des services approuvés.",
  "browsePublished": "Parcourir les produits publiés",
  "completedVisual": "Collection de lancement DomisLink terminée",
  "businessEssentials": "L’essentiel pour l’entreprise",
  "launchPreview": "Aperçu de la collection de lancement",
  "tagInvoice": "Facture et reçu",
  "tagBookkeeping": "Comptabilité",
  "tagPlan": "Plan d’affaires",
  "tagStock": "Gestion des stocks",
  "tagMarketing": "Marketing",
  "tagChurch": "Administration d’église",
  "launchEyebrow": "COLLECTION DE LANCEMENT DOMISLINK",
  "completed": "Packs terminés,",
  "notPublished": "pas encore publiés.",
  "launchIntro": "{count} véritables packs numériques ont été créés et vérifiés localement. Cet aperçu n’affiche pas de prix ; l’autorisation de publication et la livraison protégée en ligne restent en attente. Ces packs ne constituent pas un stock disponible et ne peuvent être ni achetés ni téléchargés.",
  "language": "Langue de l’aperçu",
  "languageScope": "La langue s’applique à cette page et à l’aperçu public de lancement. Les interfaces des produits publiés et des comptes restent en anglais. Les titres et références SKU officiels sont conservés ; les descriptions traduites n’indiquent pas la langue des fichiers.",
  "languageSaved": "Langue enregistrée uniquement dans ce navigateur.",
  "languageTab": "Langue modifiée pour cette visite seulement ; le stockage du navigateur est indisponible.",
  "search": "Rechercher dans la collection de lancement",
  "placeholder": "Trouver un pack ou une référence SKU…",
  "searchHint": "Recherchez par titre officiel, référence SKU ou description dans la langue choisie.",
  "filter": "Filtrer la collection de lancement",
  "browseBy": "PARCOURIR PAR",
  "sidebarNote": "Aperçu non publié uniquement. Aucun prix, stock, panier, paiement ou lien de fichier n’est affiché.",
  "compareLink": "Comparer les packs sélectionnés ({count}/{limit})",
  "packOne": "{count} pack de lancement",
  "packMany": "{count} packs de lancement",
  "preview": "APERÇU",
  "unpublished": "NON PUBLIÉ",
  "notForSale": "Non disponible à la vente",
  "removeComparison": "Retirer de la comparaison",
  "addComparison": "Ajouter à la comparaison",
  "copyPreview": "Copier le lien d’aperçu",
  "copyPreviewFor": "Copier le lien d’aperçu de {name}",
  "noMatch": "Aucun pack correspondant.",
  "showAll": "Afficher tous les packs",
  "shortlist": "VOTRE SÉLECTION",
  "compareTitle": "Comparer les packs de lancement.",
  "compareIntro": "Comparez jusqu’à {limit} packs terminés mais non publiés selon l’usage, la catégorie et le format. La sélection est conservée uniquement dans ce navigateur si le stockage est disponible. Aucun achat, prix, droit d’accès ou téléchargement n’est créé.",
  "previewFor": "Lien d’aperçu public de {sku}",
  "dismiss": "Fermer le lien",
  "badge": "NON PUBLIÉ · NON DISPONIBLE À LA VENTE",
  "sku": "SKU",
  "category": "Catégorie",
  "format": "Format",
  "contents": "Contenu",
  "removeMark": "Retirer {mark}",
  "copySummary": "Copier le résumé de comparaison",
  "hideSummary": "Masquer le résumé",
  "showSummary": "Afficher le résumé",
  "clearShortlist": "Effacer la sélection",
  "summaryLabel": "Texte de comparaison (métadonnées publiques uniquement)",
  "noneSelected": "Aucun pack sélectionné.",
  "browseLaunch": "Parcourir la collection de lancement.",
  "merchantEyebrow": "VENDEURS ET AGENTS COMMERCIAUX",
  "buildYour": "Créez votre",
  "storefront": "boutique.",
  "merchantIntro": "Utilisez votre compte DomisLink pour gérer des brouillons de vendeur ou demander une boutique d’agent, lorsque ces fonctions sont activées.",
  "accountAccess": "Accès au compte",
  "footer": "DomisLink Webstore · Aperçu du marché numérique",
  "ecosystem": "Écosystème DomisLink ↗",
  "unknown": "Pack inconnu.",
  "limitNotice": "Comparez jusqu’à 3 packs. Retirez-en un d’abord.",
  "comparisonSaved": "Sélection de comparaison mise à jour sur cet appareil.",
  "comparisonTab": "Comparaison mise à jour pour cette visite ; stockage du navigateur indisponible.",
  "comparisonCleared": "Sélection de comparaison effacée.",
  "comparisonClearedTab": "Comparaison effacée pour cette visite.",
  "previewCopied": "Lien d’aperçu public copié. Le pack n’est pas disponible à la vente.",
  "previewCopyFallback": "Sélectionnez et copiez le lien ci-dessous. Le pack n’est pas disponible à la vente.",
  "summaryCopied": "Comparaison non publiée copiée. Ceci n’est ni un achat ni un devis.",
  "summaryCopyFallback": "Sélectionnez et copiez le texte de comparaison ci-dessous.",
  "installMenu": "Utilisez le menu du navigateur pour installer Webstore ou l’ajouter à l’écran d’accueil si possible.",
  "installUnavailable": "L’installation est actuellement indisponible dans ce navigateur.",
  "summaryTitle": "DomisLink Webstore — comparaison des packs de lancement",
  "summaryDisclaimer": "APERÇU NON PUBLIÉ UNIQUEMENT — non disponible à la vente. Ceci n’est ni une commande, ni un devis, ni un état de stock, ni un droit de téléchargement.",
  "summaryContents": "Contenu",
  "summaryPreview": "Aperçu public",
  "skip": "Accéder aux aperçus de lancement",
  "quickNav": "Navigation rapide",
  "offlineTitle": "Vous êtes hors ligne",
  "offlineReconnect": "Reconnectez-vous pour parcourir la boutique en ligne. Les données de compte, achats et téléchargements ne sont jamais disponibles dans le cache hors ligne.",
  "tryAgain": "Réessayer",
  "offlineIntro": "Ce sont des descriptions d’aperçu public enregistrées avec l’application. Elles n’affichent ni disponibilité en temps réel, ni prix, ni stock. Aucun achat ni téléchargement n’est possible hors ligne.",
  "offlineScope": "Les titres et références SKU officiels sont conservés. Les descriptions traduites n’indiquent pas la langue des fichiers.",
  "offlineFoot": "DomisLink Webstore · Aperçu public hors ligne uniquement",
  "offlineLoaded": "Vous pouvez rechercher et comparer les aperçus sur cette page chargée sans Internet. Le rechargement hors ligne affiche uniquement les aperçus publics enregistrés.",
  "categories": {
   "All": "Toutes",
   "Finance": "Finance",
   "Planning": "Planification",
   "Operations": "Opérations",
   "Marketing": "Marketing",
   "Administration": "Administration"
  },
  "packs": {
   "DL-BIZ-INV-017": {
    "description": "Quatre modèles XLSX modifiables : factures et reçus vierges et exemples complétés, totaux automatiques et soldes des paiements, et guide de démarrage.",
    "format": "4 fichiers XLSX modifiables + guide"
   },
   "DL-BIZ-BK-015": {
    "description": "Classeurs XLSX vierges et exemple fictif avec registre de 300 écritures, 12 totaux mensuels, rapprochement des comptes et instructions de démarrage.",
    "format": "2 classeurs XLSX modifiables + guide"
   },
   "DL-BIZ-BP-016": {
    "description": "Modèle DOCX modifiable de quatre pages avec hypothèses financières, canevas d’affaires, actions marketing et conseils de rédaction.",
    "format": "DOCX modifiable"
   },
   "DL-BIZ-INVST-037": {
    "description": "Classeur XLSX vierge pour 60 références SKU et 300 mouvements de stock, avec vérifications de réapprovisionnement, rapprochement des inventaires, exercices et guide de démarrage.",
    "format": "XLSX modifiable + exercices"
   },
   "DL-CRE-ADS-018": {
    "description": "Un pack de modèles numériques pour planifier et préparer des publicités sur les réseaux sociaux.",
    "format": "Pack de modèles numériques"
   },
   "DL-CH-ADM-019": {
    "description": "Une boîte à outils d’administration d’église pour organiser les activités récurrentes d’un ministère.",
    "format": "Boîte à outils numérique"
   },
   "DL-BIZ-CUST-038": {
    "description": "Un kit de démarrage pour organiser les relations clients et les tâches de suivi.",
    "format": "Kit de démarrage numérique"
   },
   "DL-BIZ-CASH-039": {
    "description": "Un planificateur pour organiser les entrées et sorties de trésorerie et les budgets.",
    "format": "Planificateur numérique"
   },
   "DL-BIZ-MKT-059": {
    "description": "Un kit de démarrage pour aider les vendeurs à préparer et organiser leur activité sur une place de marché.",
    "format": "Kit de démarrage numérique"
   }
  }
 },
 "es": {
  "liteMode": "Modo ligero",
  "shareComparison": "Compartir esta comparación",
  "closeShare": "Cerrar herramientas para compartir",
  "shareHeading": "Invitar a alguien a explorar estos paquetes",
  "shareIntro": "Comparte solo las vistas previas públicas seleccionadas. No incluye datos personales, códigos de seguimiento, cotizaciones ni compras.",
  "shareLinkLabel": "Enlace de comparación para compartir",
  "copyShareLink": "Copiar enlace de comparación",
  "nativeShare": "Compartir desde este dispositivo",
  "shareCopied": "Enlace de comparación copiado.",
  "shareManual": "Selecciona y copia el enlace o escanea el código QR.",
  "sharePrepared": "Compartir se ha transferido al dispositivo; no se confirma la entrega.",
  "shareCancelled": "Se canceló el envío.",
  "shareQr": "Código QR de esta comparación pública",
  "openShare": "Abrir enlace de comparación",
  "shareMessageLabel": "Borrador de mensaje público",
  "shareMessage": "Explora estas vistas previas de paquetes empresariales de DomisLink Webstore. Estos paquetes no están publicados ni a la venta.",
  "shareConsent": "Compartiré este mensaje solo con alguien que lo haya solicitado o haya dado su consentimiento.",
  "shareWhatsApp": "Abrir borrador de WhatsApp (elige al destinatario y envíalo tú mismo)",
  "qrAttribution": "Atribución de la biblioteca QR",
  "sharedOpened": "Comparación compartida cargada para esta visita; no sustituye tu selección guardada a menos que la edites.",
  "invalidSharedComparison": "Este enlace de comparación no es válido. Explora o elige tus propios paquetes.",
  "marketplace": "Mercado digital DomisLink",
  "previewNotice": "Catálogo de vista previa — compras no disponibles",
  "install": "Instalar aplicación",
  "navigation": "Navegación principal",
  "published": "Productos publicados",
  "launch": "Colección de lanzamiento no publicada",
  "merchants": "Para comerciantes",
  "account": "Cuenta de comprador / comerciante",
  "heroMain": "Productos digitales",
  "heroFor": "para",
  "heroBusiness": "empresas.",
  "heroIntro": "Explore productos de comerciantes aprobados de forma independiente y los primeros paquetes DomisLink completados. La disponibilidad, los precios y las compras dependen de servicios aprobados.",
  "browsePublished": "Explorar productos publicados",
  "completedVisual": "Colección de lanzamiento DomisLink completada",
  "businessEssentials": "Herramientas esenciales de empresa",
  "launchPreview": "Vista previa de la colección de lanzamiento",
  "tagInvoice": "Factura y recibo",
  "tagBookkeeping": "Contabilidad",
  "tagPlan": "Plan de negocios",
  "tagStock": "Control de inventario",
  "tagMarketing": "Marketing",
  "tagChurch": "Administración de iglesia",
  "launchEyebrow": "COLECCIÓN DE LANZAMIENTO DOMISLINK",
  "completed": "Paquetes completados,",
  "notPublished": "aún no publicados.",
  "launchIntro": "Se han creado y comprobado localmente {count} paquetes digitales reales. Esta vista previa no muestra precios; faltan la aprobación de publicación y la entrega protegida en línea. Estos paquetes no son existencias disponibles y no se pueden comprar ni descargar.",
  "language": "Idioma de la vista previa",
  "languageScope": "El idioma se aplica a esta página y a la vista previa pública de lanzamiento. Las interfaces de productos publicados y cuentas siguen en inglés. Se conservan títulos y SKU oficiales; las descripciones traducidas no indican el idioma de los archivos.",
  "languageSaved": "Idioma guardado solo en este navegador.",
  "languageTab": "Idioma cambiado solo para esta visita; el almacenamiento del navegador no está disponible.",
  "search": "Buscar en la colección de lanzamiento",
  "placeholder": "Buscar un paquete o SKU…",
  "searchHint": "Busque por título oficial, SKU o descripción en el idioma elegido.",
  "filter": "Filtrar la colección de lanzamiento",
  "browseBy": "EXPLORAR POR",
  "sidebarNote": "Solo vista previa no publicada. No se muestran precios, existencias, carrito, pagos ni enlaces a archivos.",
  "compareLink": "Comparar paquetes seleccionados ({count}/{limit})",
  "packOne": "{count} paquete de lanzamiento",
  "packMany": "{count} paquetes de lanzamiento",
  "preview": "VISTA PREVIA",
  "unpublished": "NO PUBLICADO",
  "notForSale": "No está a la venta",
  "removeComparison": "Quitar de la comparación",
  "addComparison": "Añadir a la comparación",
  "copyPreview": "Copiar enlace de vista previa",
  "copyPreviewFor": "Copiar enlace de vista previa de {name}",
  "noMatch": "No hay paquetes coincidentes.",
  "showAll": "Mostrar todos los paquetes",
  "shortlist": "SU SELECCIÓN",
  "compareTitle": "Comparar paquetes de lanzamiento.",
  "compareIntro": "Compare hasta {limit} paquetes completados pero no publicados por uso, categoría y formato. La selección se guarda solo en este navegador si hay almacenamiento. No se crea ninguna compra, precio, derecho de acceso ni descarga.",
  "previewFor": "Enlace de vista previa público de {sku}",
  "dismiss": "Cerrar enlace",
  "badge": "NO PUBLICADO · NO ESTÁ A LA VENTA",
  "sku": "SKU",
  "category": "Categoría",
  "format": "Formato",
  "contents": "Contenido",
  "removeMark": "Quitar {mark}",
  "copySummary": "Copiar resumen de comparación",
  "hideSummary": "Ocultar resumen",
  "showSummary": "Mostrar resumen",
  "clearShortlist": "Borrar selección",
  "summaryLabel": "Texto de comparación (solo metadatos públicos)",
  "noneSelected": "Ningún paquete seleccionado.",
  "browseLaunch": "Explorar la colección de lanzamiento.",
  "merchantEyebrow": "COMERCIANTES Y AGENTES DE VENTAS",
  "buildYour": "Cree su",
  "storefront": "tienda.",
  "merchantIntro": "Use su cuenta DomisLink para gestionar borradores de comerciante o solicitar una tienda de agente cuando estas funciones estén habilitadas.",
  "accountAccess": "Acceso a la cuenta",
  "footer": "DomisLink Webstore · Vista previa del mercado digital",
  "ecosystem": "Ecosistema DomisLink ↗",
  "unknown": "Paquete desconocido.",
  "limitNotice": "Compare hasta 3 paquetes. Quite uno primero.",
  "comparisonSaved": "Selección de comparación actualizada en este dispositivo.",
  "comparisonTab": "Comparación actualizada para esta visita; almacenamiento del navegador no disponible.",
  "comparisonCleared": "Selección de comparación borrada.",
  "comparisonClearedTab": "Comparación borrada para esta visita.",
  "previewCopied": "Enlace de vista previa público copiado. El paquete no está a la venta.",
  "previewCopyFallback": "Seleccione y copie el enlace de vista previa de abajo. El paquete no está a la venta.",
  "summaryCopied": "Comparación no publicada copiada. Esto no es una compra ni una cotización.",
  "summaryCopyFallback": "Seleccione y copie el texto de comparación de abajo.",
  "installMenu": "Use el menú del navegador para instalar Webstore o añadirlo a la pantalla de inicio si se admite.",
  "installUnavailable": "La instalación no está disponible en este navegador ahora.",
  "summaryTitle": "DomisLink Webstore — comparación de paquetes de lanzamiento",
  "summaryDisclaimer": "SOLO VISTA PREVIA NO PUBLICADA — no está a la venta. Esto no es un pedido, cotización, registro de existencias ni derecho de descarga.",
  "summaryContents": "Contenido",
  "summaryPreview": "Vista previa pública",
  "skip": "Saltar a las vistas previas de lanzamiento",
  "quickNav": "Navegación rápida",
  "offlineTitle": "Está sin conexión",
  "offlineReconnect": "Reconéctese para explorar la tienda en línea. Los datos de cuenta, compras y descargas nunca están disponibles en la caché sin conexión.",
  "tryAgain": "Reintentar",
  "offlineIntro": "Estas son descripciones de vista previa públicas guardadas con la aplicación. No muestran disponibilidad en tiempo real, precios ni existencias. Nada se puede comprar ni descargar sin conexión.",
  "offlineScope": "Se conservan títulos y SKU oficiales. Las descripciones traducidas no indican el idioma de los archivos.",
  "offlineFoot": "DomisLink Webstore · Solo vista previa pública sin conexión",
  "offlineLoaded": "Puede buscar y comparar las vistas previas en esta página cargada sin Internet. La recarga sin conexión muestra solo vistas previas públicas guardadas.",
  "categories": {
   "All": "Todas",
   "Finance": "Finanzas",
   "Planning": "Planificación",
   "Operations": "Operaciones",
   "Marketing": "Marketing",
   "Administration": "Administración"
  },
  "packs": {
   "DL-BIZ-INV-017": {
    "description": "Cuatro plantillas XLSX editables: facturas y recibos en blanco y ejemplos resueltos, totales automáticos y saldos de pagos, y una guía de inicio rápido.",
    "format": "4 archivos XLSX editables + guía"
   },
   "DL-BIZ-BK-015": {
    "description": "Libros XLSX en blanco y ejemplo ficticio con registro de 300 asientos, 12 totales mensuales, conciliación de cuentas e instrucciones de inicio.",
    "format": "2 libros XLSX editables + guía"
   },
   "DL-BIZ-BP-016": {
    "description": "Plantilla DOCX editable de cuatro páginas con supuestos financieros, lienzo de negocio, acciones de marketing y orientación para redactar.",
    "format": "DOCX editable"
   },
   "DL-BIZ-INVST-037": {
    "description": "Libro XLSX en blanco para 60 SKU y 300 movimientos de existencias, con comprobaciones de reposición, conciliación del recuento, ejercicios y guía de inicio.",
    "format": "XLSX editable + ejercicios"
   },
   "DL-CRE-ADS-018": {
    "description": "Un paquete de plantillas digitales para planificar y preparar anuncios en redes sociales.",
    "format": "Paquete de plantillas digitales"
   },
   "DL-CH-ADM-019": {
    "description": "Un conjunto de herramientas de administración de iglesia para organizar las actividades recurrentes de un ministerio.",
    "format": "Kit digital"
   },
   "DL-BIZ-CUST-038": {
    "description": "Un kit inicial para organizar relaciones con clientes y tareas de seguimiento.",
    "format": "Kit inicial digital"
   },
   "DL-BIZ-CASH-039": {
    "description": "Un planificador para organizar entradas y salidas de efectivo y presupuestos.",
    "format": "Planificador digital"
   },
   "DL-BIZ-MKT-059": {
    "description": "Un kit inicial para ayudar a los comerciantes a preparar y organizar su actividad en un mercado.",
    "format": "Kit inicial digital"
   }
  }
 }
}
const audit=auditLocaleBundles({defaultLocale:'en',plannedLocales:LAUNCH_LOCALES,bundles:launchMessages,reviewedLocales:['fr','es']})
if(!audit.ready)throw Error('Incomplete launch-preview translations')
export function normalizedLaunchLocale(value){
 // Only explicit supported browser choices, never inferred market or account settings.
 return resolveLocale({preferredLocale:LAUNCH_LOCALES.includes(value)?value:undefined,supportedLocales:audit.supportedLocales,defaultLocale:'en'})
}
export function readLaunchLocale(storage){
 try{return normalizedLaunchLocale(storage?.getItem(LAUNCH_LOCALE_KEY))}catch{return 'en'}
}
export function saveLaunchLocale(storage,value){
 if(!LAUNCH_LOCALES.includes(value))return false
 try{storage.setItem(LAUNCH_LOCALE_KEY,value);return true}catch{return false}
}
export function launchTranslator(locale='en'){
 return createTranslator({messages:launchMessages[normalizedLaunchLocale(locale)],fallbackMessages:launchMessages.en})
}
export function localizedLaunchPack(item,locale='en'){
 const selected=normalizedLaunchLocale(locale)
 if(selected==='en')return item
 const messages=launchMessages[selected],pack=Object.hasOwn(messages.packs,item.sku)?messages.packs[item.sku]:null
 return {...item,category:Object.hasOwn(messages.categories,item.category)?messages.categories[item.category]:item.category,description:pack?.description??item.description,format:pack?.format??item.format}
}
export function localizedLaunchCategory(category,locale='en'){
 const categories=launchMessages[normalizedLaunchLocale(locale)].categories
 return Object.hasOwn(categories,category)?categories[category]:category
}
