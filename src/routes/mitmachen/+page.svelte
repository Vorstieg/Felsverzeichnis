<script lang="ts">
	import { base } from '$app/paths';
	import Logo from '$lib/components/ui/Logo.svelte';
	import { felsstudioUrl } from '$lib/config.js';

	const studio = felsstudioUrl.replace(/\/$/, '');
	const bischof = 'europe/austria/salzburg/dachstein-gebirge/bischofsmuetze';
	const ofen = 'europe/austria/lower-austria/wienerwald/roter-ofen/Hauptsektor';

	const tasks = [
		{
			id: 'fix-info',
			icon: 'fa-pen-to-square',
			accent: 'accent-slate',
			time: '~2 Min.',
			title: 'Text, Infos oder Fotos korrigieren',
			description:
				'Beschreibung, Zustiegshinweise, Sperren, Felsart oder Übersichtsfotos bei einem bestehenden Gebiet ergänzen.',
			ctaLabel: 'Gebiet suchen & bearbeiten',
			href: `${studio}/crags/select`,
			guides: [{ id: 'gebiete', label: 'Anleitung' }]
		},
		{
			id: 'add-topo',
			icon: 'fa-route',
			accent: 'accent-blue',
			time: '~5–15 Min.',
			title: '2D-Topo oder Route hinzufügen',
			description:
				'Wandfoto hochladen, Sportkletterrouten oder Mehrseillängen zeichnen, Fixpunkte und eigene Symbole setzen.',
			ctaLabel: '2D Studio öffnen',
			href: `${studio}/topos/2d/select`,
			guides: [
				{ id: 'sportklettern', label: 'Sportklettern' },
				{ id: 'alpinklettern', label: 'Mehrseillängen' }
			]
		},
		{
			id: 'add-access',
			icon: 'fa-person-hiking',
			accent: 'accent-teal',
			time: '~5 Min.',
			title: 'Anreise, Parkplatz oder GPX ergänzen',
			description:
				'Öffi-Haltestellen, Parkplätze, Hütten sowie Zustiegs- und Abstiegswege eintragen oder als GPX importieren.',
			ctaLabel: 'Gebiet & Wege öffnen',
			href: `${studio}/crags/select`,
			guides: [
				{ id: 'zugang', label: 'Anreise' },
				{ id: 'gpx', label: 'GPX bearbeiten' }
			]
		},
		{
			id: 'new-crag',
			icon: 'fa-mountain',
			accent: 'accent-amber',
			time: '~10 Min.',
			title: 'Neues Klettergebiet anlegen',
			description:
				'Ein fehlendes Gebiet mit Position auf der Karte, Sektoren, Beschreibung und erstem Topo neu erstellen.',
			ctaLabel: 'Neues Gebiet anlegen',
			href: `${studio}/crags/editor`,
			guides: [{ id: 'gebiete', label: 'Schritt für Schritt' }]
		}
	];

	const chapters = [
		{ id: 'gebiete', num: '01', label: 'Gebiete & Sektoren' },
		{ id: 'zugang', num: '02', label: 'Anreise & Öffis' },
		{ id: 'sportklettern', num: '03', label: '2D-Topo' },
		{ id: 'alpinklettern', num: '04', label: 'Mehrseillängen' },
		{ id: 'gpx', num: '05', label: 'GPX & Wege' },
		{ id: 'einreichen', num: '06', label: 'Einreichen' }
	];
</script>

<svelte:head>
	<title>Mitmachen · Felsstudio-Anleitung | Felsverzeichnis</title>
	<meta
		name="description"
		content="Klettergebiete ergänzen, Anreise und GPX-Zustiege eintragen oder 2D-Topos und Mehrseillängen zeichnen – kostenlos und ohne Konto direkt im Browser."
	/>
</svelte:head>

{#snippet screenshot(file: string, alt: string, caption: string)}
	<figure class="shot">
		<a
			href="{base}/guides/felsstudio/{file}.png"
			target="_blank"
			rel="noreferrer"
			aria-label="{alt} – Screenshot in voller Größe öffnen"
		>
			<img
				src="{base}/guides/felsstudio/{file}.png"
				{alt}
				width="1440"
				height="1000"
				loading="lazy"
			/>
		</a>
		<figcaption>
			{caption}
			<span class="shot-hint">Zum Vergrößern anklicken</span>
		</figcaption>
	</figure>
{/snippet}

<div
	class="guide text-ink pointer-events-auto fixed inset-0 z-[6000] overflow-y-auto bg-[#faf9f8]"
	lang="de"
>
	<header class="topbar">
		<div class="shell topbar-inner">
			<a class="brand" href="{base}/map">
				<Logo class="h-5 w-5" />
				<span>Felsverzeichnis</span>
			</a>
			<div class="topbar-actions">
				<a class="nav-link" href="{base}/map">Zur Karte</a>
				<a class="btn-primary btn-sm" href="{studio}/crags/select" target="_blank" rel="noreferrer">
					Felsstudio öffnen <span aria-hidden="true">↗</span>
				</a>
			</div>
		</div>
	</header>

	<main class="shell guide-main">
		<!-- Hero -->
		<section class="hero" aria-labelledby="mitmachen-heading">
			<div class="pill-row">
				<span class="pill">Ohne Konto</span>
				<span class="pill">Direkt im Browser</span>
				<span class="pill">Kostenlos &amp; offen</span>
			</div>
			<h1 id="mitmachen-heading">Mitmachen im Felsverzeichnis</h1>
			<p class="lead">
				Hilf mit, Topos und Toureninfos dauerhaft frei zugänglich zu halten. Auch eine einzelne
				fehlende Route, eine korrigierte Gehzeit oder ein neues Wandfoto hilft – du musst kein
				komplettes Gebiet anlegen.
			</p>
		</section>

		<!-- Task-first 2x2 entry cards -->
		<section class="tasks-section" aria-label="Was möchtest du beitragen?">
			<div class="tasks-grid">
				{#each tasks as task}
					<article class="task-card {task.accent}" data-testid="mitmachen-task-{task.id}">
						<div class="task-head">
							<span class="task-icon" aria-hidden="true">
								<i class="fa-solid {task.icon}"></i>
							</span>
							<span class="task-time">{task.time}</span>
						</div>
						<h2>{task.title}</h2>
						<p>{task.description}</p>
						<div class="task-footer">
							<a class="btn-card" href={task.href} target="_blank" rel="noreferrer">
								{task.ctaLabel} <span aria-hidden="true">↗</span>
							</a>
							<div class="task-guides">
								{#each task.guides as guide}
									<a class="anchor-link" href="#{guide.id}">{guide.label} ↓</a>
								{/each}
							</div>
						</div>
					</article>
				{/each}
			</div>

			<!-- 3-step micro flow -->
			<ol class="flow-strip" aria-label="Ablauf eines Beitrags">
				<li>
					<span class="flow-num">1</span>
					<div>
						<strong>Im Browser bearbeiten</strong>
						<span>Entwürfe werden lokal automatisch gespeichert.</span>
					</div>
				</li>
				<li>
					<span class="flow-num">2</span>
					<div>
						<strong>Prüfen &amp; Einreichen</strong>
						<span>Oben rechts im Studio – komplett ohne Login.</span>
					</div>
				</li>
				<li>
					<span class="flow-num">3</span>
					<div>
						<strong>Veröffentlichung</strong>
						<span>Nach kurzer Prüfung direkt live im Felsverzeichnis.</span>
					</div>
				</li>
			</ol>

			<div class="examples-bar">
				<span class="examples-label">Direkt an echten Beispielen ausprobieren:</span>
				<a href="{studio}/topos/2d/editor/{ofen}" target="_blank" rel="noreferrer">
					Roter Ofen · Sportklettern ↗
				</a>
				<a href="{studio}/topos/2d/editor/{bischof}" target="_blank" rel="noreferrer">
					Bischofsmütze · Mehrseillänge ↗
				</a>
			</div>
		</section>

		<!-- Chapter jump navigation -->
		<nav class="chapter-nav" aria-label="Kapitel der Anleitung">
			<span class="chapter-nav-title">Kurzanleitung nach Thema</span>
			<div class="chapter-pills">
				{#each chapters as chapter}
					<a class="chapter-pill" href="#{chapter.id}">
						<span class="chapter-num">{chapter.num}</span>
						<span>{chapter.label}</span>
					</a>
				{/each}
			</div>
		</nav>

		<!-- Chapter 01 -->
		<section id="gebiete" class="chapter">
			<div class="chapter-header">
				<p class="eyebrow">01 · Gebiete &amp; Sektoren</p>
				<h2>Gebiet ergänzen oder neu anlegen</h2>
				<p class="chapter-intro">
					Im <strong>Karteneditor</strong> pflegst du Name, Lage, Beschreibung, Fotos und Sektoren.
					Für eine schnelle Textkorrektur öffnest du einfach das bestehende Gebiet, passt
					<strong>Beschreibung (DE)</strong> an und reichst direkt ein.
				</p>
			</div>

			<ol class="step-list">
				<li>
					Öffne den
					<a href="{studio}/crags/select" target="_blank" rel="noreferrer">Karteneditor ↗</a>
					und suche nach dem Gebiet – oder starte über
					<a href="{studio}/crags/editor" target="_blank" rel="noreferrer">Neues Gebiet ↗</a>, falls
					es noch fehlt.
				</li>
				<li>
					Trage <strong>Name</strong>, <strong>Eintragsart</strong> (in der Regel
					<strong>Fels</strong>) und <strong>Kletterarten</strong> ein. Die Kennung (ID) wird
					automatisch erzeugt; unter <strong>Speicherort</strong> schlägt dir das Studio den passenden
					Ordner anhand der Position vor.
				</li>
				<li>
					Ergänze <strong>Beschreibung (DE)</strong>, <strong>Felsart</strong>,
					<strong>Absicherung</strong> und eigene Übersichtsfotos unter
					<strong>Bilder → + Hinzufügen</strong>.
				</li>
				<li>
					Lege unter <strong>Lage bearbeiten</strong> per Klick einen <strong>Punkt</strong> oder
					eine <strong>Fläche</strong> auf der Karte fest (oder gib Koordinaten direkt ein).
				</li>
				<li>
					Unterteile größere Gebiete im Reiter <strong>Sektoren</strong> in einzelne Wandbereiche
					und springe von jeder Sektorkarte direkt über <strong>2D-Topo</strong> in den Topo-Editor.
				</li>
			</ol>

			<details class="deep-dive">
				<summary>Gebiet, Fels und Sektor: Was gehört wohin?</summary>
				<p>
					Die Hierarchie lautet <strong>Übergeordnetes Gebiet → Fels → Sektor</strong>. Ein
					Klettergebiet heißt im Editor <strong>Fels</strong> (auch wenn es mehrere Wände umfasst).
					Beispiel: <strong>Dachstein-Gebirge</strong> ist das übergeordnete Gebiet,
					<strong>Bischofsmütze</strong> der Fels; am <strong>Roten Ofen</strong> sind
					<strong>Hauptsektor</strong> und <strong>Südwestpfeiler</strong> Sektoren desselben Felses.
					Ordne Topos immer dem passenden Fels oder Sektor zu.
				</p>
			</details>

			<div class="shot-grid">
				{@render screenshot(
					'07-gebiet',
					'Bischofsmütze im Karteneditor mit Gebietsdaten, Art, Kletterarten und Beschreibungen',
					'Gebietsdaten der Bischofsmütze im Karteneditor.'
				)}
				{@render screenshot(
					'08-geometrie',
					'Lage bearbeiten für die Bischofsmütze mit Punkt, Fläche und Koordinatenfeldern',
					'Punkt oder Fläche bestimmen, wie das Gebiet auf der Karte erscheint.'
				)}
			</div>
		</section>

		<!-- Chapter 02 -->
		<section id="zugang" class="chapter">
			<div class="chapter-header">
				<p class="eyebrow">02 · Anreise &amp; Öffis</p>
				<h2>Zustieg, Parkplätze, Hütten und öffentliche Verkehrsmittel</h2>
				<p class="chapter-intro">
					Gute Anreiseinfos sparen Zeit vor Ort und helfen bei der klimafreundlichen Anfahrt. Setze
					relevante Punkte direkt auf der Karte im <strong>Karteneditor</strong> und beschreibe Gehzeiten,
					Abzweigungen oder saisonale Sperren.
				</p>
			</div>

			<div class="mini-cards">
				<div class="mini-card">
					<h3><i class="fa-solid fa-square-parking" aria-hidden="true"></i> Parkplätze</h3>
					<p>
						Mit <strong>Parkplatz</strong> den Ausgangspunkt setzen und Parkmöglichkeiten, Gebühren oder
						Einschränkungen ergänzen.
					</p>
				</div>
				<div class="mini-card">
					<h3><i class="fa-solid fa-house-chimney" aria-hidden="true"></i> Hütten</h3>
					<p>
						Mit <strong>Hütte</strong> relevante Stützpunkte markieren – z. B. die Hofpürgelhütte als
						Ausgangspunkt zur Bischofsmütze.
					</p>
				</div>
				<div class="mini-card">
					<h3><i class="fa-solid fa-train-subway" aria-hidden="true"></i> Öffis</h3>
					<p>
						Mit <strong>Haltestelle</strong> Bus- oder Bahnhaltestellen samt Namen, Verbindung zum Zustieg
						und saisonalen Hinweisen eintragen.
					</p>
				</div>
			</div>

			<p>
				Im Reiter <strong>Anreise &amp; Wege</strong> kannst du alle gesetzten Punkte benennen und
				bearbeiten. Zustiegs- und Abstiegswege zeichnest oder importierst du über
				<strong>Wege</strong> (Details im <a href="#gpx">GPX-Kapitel</a>).
			</p>

			{@render screenshot(
				'10-anreise',
				'Bischofsmütze im Karteneditor mit Haltestellen, Parkplätzen, Hütten und Zustiegswegen',
				'Alle Anreisepunkte und Wege werden zentral im Reiter Anreise & Wege verwaltet.'
			)}
		</section>

		<!-- Chapter 03 -->
		<section id="sportklettern" class="chapter">
			<div class="chapter-header">
				<p class="eyebrow">03 · 2D-Topo</p>
				<h2>Vom Wandfoto zur Sportkletterroute</h2>
				<p class="chapter-intro">
					Lade ein eigenes Wandfoto hoch (oder zeichne Felskonturen mit <strong>Umriss</strong>) und
					setze Routen, Fixpunkte, eigene Symbole und Hinweise direkt auf der Wand. Verwende nur
					Bilder und Texte, für deren Veröffentlichung du die Rechte besitzt.
				</p>
			</div>

			<ol class="step-list">
				<li>
					Öffne ein bestehendes Topo über die
					<a href="{studio}/topos/2d/select" target="_blank" rel="noreferrer">2D-Studio-Auswahl ↗</a
					>
					oder wechsle aus einem offenen Gebietsentwurf über den Umschalter oben (<strong
						>Karteneditor | Topo | 3D Topo</strong
					>) direkt ins 2D-Topo.
				</li>
				<li>
					Lade im Reiter <strong>Info</strong> ein Hintergrundbild hoch (mit optionalem Zuschneiden &amp;
					Kontrast) und ergänze Autor, Beschreibung und Wandausrichtung.
				</li>
				<li>
					Wähle <strong>Route</strong>, klicke den Verlauf vom Einstieg bis zum Umlenker und
					schließe die Linie per Doppelklick, <strong>Enter</strong> oder
					<strong>Abschließen</strong> ab.
				</li>
				<li>
					Ergänze rechts unter <strong>Routen</strong> den <strong>Namen</strong>, die Art
					<strong>Sportklettern</strong>, den <strong>Grad</strong> samt Skala sowie bekannte Angaben
					zu Länge und Absicherung. Lass unbekannte Werte einfach leer.
				</li>
				<li>
					Setze bekannte Haken, Umlenker oder eigene Symbole über <strong>Fixpunkte</strong>,
					Felskonturen über <strong>Umriss</strong> und optionale Detailbilder über die
					<strong>Ebenen</strong>. Mit <strong>Vorschau</strong> und <strong>PDF</strong> prüfst du das
					fertige Führerblatt direkt.
				</li>
			</ol>

			{@render screenshot(
				'03-sportklettern',
				'Roter Ofen, Hauptsektor, im Felsstudio mit Sportkletterrouten und Eingabefeldern für Zwergeneck',
				'Sportklettern am Roten Ofen: Jede Route hat einen eigenen Verlauf, Grad, Länge und Beschreibung.'
			)}
		</section>

		<!-- Chapter 04 -->
		<section id="alpinklettern" class="chapter">
			<div class="chapter-header">
				<p class="eyebrow">04 · Mehrseillängen</p>
				<h2>Eine Tour, mehrere Seillängen</h2>
				<p class="chapter-intro">
					Für alpine Touren wie den <strong>Normalweg an der Bischofsmütze</strong> bündelt das
					Werkzeug <strong>Mehrseillänge</strong> alle einzelnen Seillängen, Stände und Varianten in einer
					gemeinsamen Route.
				</p>
			</div>

			<ol class="step-list">
				<li>
					Wähle <strong>Mehrseillänge</strong>, zeichne die erste Seillänge vom Einstieg bis zum
					ersten Stand und bestätige mit <strong>Abschließen</strong>.
				</li>
				<li>
					Zeichne jede weitere Seillänge vom vorherigen bis zum nächsten Stand. Nach der letzten
					Länge wechselst du zu <strong>Auswählen</strong>.
				</li>
				<li>
					Vergib im Reiter <strong>Routen</strong> den Tourennamen und trage für
					<em>jede Seillänge</em> Schwierigkeit, Länge und Absicherung ein. Weitere Längen oder
					<strong>Varianten</strong> ergänzt du direkt in der Routenansicht.
				</li>
				<li>
					Setze bekannte Standplätze, Haken oder Geländemerkmale über <strong>Fixpunkte</strong> und prüfe,
					ob Standplätze sauber mit den Seillängenenden zusammenpassen.
				</li>
			</ol>

			<div class="shot-grid">
				{@render screenshot(
					'04-mehrseillaengen',
					'Normalweg an der Bischofsmütze mit Liste seiner Seillängen und Eingabefeldern für Grad und Länge',
					'Zusammenhängende Mehrseillängentour mit einzeln gepflegten Seillängen.'
				)}
				{@render screenshot(
					'05-fixpunkte',
					'Fixpunkte des Bischofsmütze-Topos im Felsstudio mit Symbolen für Sicherungspunkte',
					'Fixpunkte und Geländeformen machen den alpinen Verlauf schnell lesbar.'
				)}
			</div>
		</section>

		<!-- Chapter 05 -->
		<section id="gpx" class="chapter">
			<div class="chapter-header">
				<p class="eyebrow">05 · GPX &amp; Wege</p>
				<h2>Zustieg, Tourenweg und Abstieg auf der Karte</h2>
				<p class="chapter-intro">
					Wandlinien gehören ins <strong>2D Studio</strong>, geografische Wege auf der Karte in den
					<strong>Karteneditor</strong>. Dort importierst du GPX-Tracks, zeichnest Wege entlang von
					Pfaden und weist sie dem Gebiet oder einzelnen Touren zu.
				</p>
			</div>

			<ol class="step-list">
				<li>
					Öffne im <strong>Karteneditor</strong> das Werkzeug <strong>Wege</strong> und importiere
					eine GPX-Datei unter <strong>Wegwerkzeuge → GPX importieren</strong> – oder zeichne mit
					<strong>Track verlängern</strong> (<em>Wegen folgen</em> oder <em>Gerade Linien</em>).
				</li>
				<li>
					Verschiebe einzelne Punkte per Drag-and-Drop, füge über Mittelpunkte neue Stützpunkte ein
					oder kürze überflüssige Enden mit <strong>Vor / Nach Punkt kürzen</strong>.
				</li>
				<li>
					Übernimm den fertigen Track mit <strong>Bearbeitung abschließen</strong> (oder reiche
					direkt ein – offene Wegbearbeitungen werden automatisch übernommen) und weise bei Bedarf
					die Rolle <strong>Zustieg</strong>, <strong>Hauptverlauf</strong>,
					<strong>Abstieg</strong> oder <strong>Variante</strong> zu.
				</li>
			</ol>

			<details class="deep-dive">
				<summary>Tipps zu GPS-Drift &amp; „Vereinfachen“</summary>
				<p>
					Unter <strong>Wegwerkzeuge → Bereinigen</strong> entfernt
					<strong>GPS-Drift bereinigen</strong> dichte Punktknäuel aus Pausen. Mit
					<strong>Vereinfachen</strong> reduzierst du unnötig viele Zwischenpunkte über eine
					<strong>Vereinfachungstoleranz (m)</strong>: Am Bischofsmütze-Zustieg schrumpft der Track
					von 166 Punkten bei 5 m Toleranz auf 65 Punkte, bei 10 m auf 33 Punkte. Mit
					<strong>Rückgängig</strong> kannst du Toleranzen risikolos vergleichen.
				</p>
			</details>

			{@render screenshot(
				'09-gpx-bearbeiten',
				'GPX-Zustieg von der Hofpürgelhütte zur Bischofsmütze im Karteneditor mit Wegwerkzeugen',
				'GPX-Import und Punktbearbeitung am Zustieg von der Hofpürgelhütte zur Bischofsmütze.'
			)}
		</section>

		<!-- Chapter 06 -->
		<section id="einreichen" class="chapter">
			<div class="chapter-header">
				<p class="eyebrow">06 · Prüfen &amp; Einreichen</p>
				<h2>Beitrag absenden – ganz ohne Konto</h2>
				<p class="chapter-intro">
					Wenn deine Änderungen passen, klickst du oben rechts im Studio auf
					<strong>Prüfen &amp; Einreichen</strong>. Du siehst eine kompakte Zusammenfassung deiner
					Änderungen und sendest sie mit einem Klick zur Freigabe ab.
				</p>
			</div>

			<ul class="checklist">
				<li>Gebiet, Sektor und Kartenposition stimmen.</li>
				<li>Routennamen, Bewertungsskala, Grade und bekannte Längen sind geprüft.</li>
				<li>Bei Mehrseillängen passen Reihenfolge und Standplätze zusammen.</li>
				<li>Du hast die Rechte an hochgeladenen Fotos und Texten (Autor optional angeben).</li>
			</ul>

			<details class="deep-dive">
				<summary>Was ist der Unterschied zwischen Entwurf und Einreichen?</summary>
				<p>
					<strong>Automatische Speicherung</strong> hält deinen Entwurf lokal im Browser, sodass du
					jederzeit zwischen <strong>Karteneditor</strong>, <strong>2D-Topo</strong> und
					<strong>3D-Topo</strong> wechseln oder später weiterarbeiten kannst. Erst
					<strong>Zur Prüfung einreichen</strong> übermittelt deine Änderungen ans Felsverzeichnis.
				</p>
			</details>

			{@render screenshot(
				'06-einreichen',
				'Roter Ofen im Felsstudio mit dem Dialog Prüfen & Einreichen, betroffenen Dateien und Wechsel zwischen den Editoren',
				'Über „Zur Prüfung einreichen“ prüfst du alle Änderungen vorab und sendest deinen Entwurf ab – ein Konto ist nicht erforderlich.'
			)}
		</section>

		<!-- Warm personal footer CTA -->
		<footer class="invitation">
			<div class="invitation-copy">
				<p class="eyebrow">Gemeinsam wird die Sammlung besser</p>
				<h2>Dein erstes Topo? Ich freue mich darauf.</h2>
				<p>
					Auch kleine Ergänzungen und Korrekturen helfen weiter. Sag gerne Bescheid, was fehlt oder
					wo du hängen bleibst.
				</p>
				<p class="beer-note">
					<i class="fa-solid fa-beer-mug-empty" aria-hidden="true"></i>
					<strong>Für jedes eingereichte Topo zahle ich gerne ein Bier!</strong>
				</p>
			</div>
			<div class="invitation-actions">
				<a class="btn-primary" href="{studio}/crags/select" target="_blank" rel="noreferrer">
					Jetzt ein Gebiet ergänzen <span aria-hidden="true">↗</span>
				</a>
				<a
					class="btn-secondary"
					href="mailto:office@vorstieg.eu?subject=Feedback%20zu%20Felsstudio"
				>
					Feedback schicken
				</a>
			</div>
		</footer>
	</main>
</div>

<style>
	.guide {
		scroll-behavior: smooth;
		line-height: 1.65;
		color: #1e293b;
	}
	.shell {
		width: min(100% - 2.5rem, 62rem);
		margin-inline: auto;
	}

	/* Sticky Header */
	.topbar {
		position: sticky;
		top: 0;
		z-index: 20;
		background: rgba(255, 255, 255, 0.94);
		backdrop-filter: blur(10px);
		border-bottom: 1px solid #e2e8f0;
	}
	.topbar-inner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding-block: 0.75rem;
	}
	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 700;
		color: #0f172a;
		text-decoration: none;
	}
	.topbar-actions {
		display: flex;
		align-items: center;
		gap: 0.85rem;
	}
	.nav-link {
		font-size: 0.875rem;
		font-weight: 600;
		color: #475569;
		text-decoration: none;
	}
	.nav-link:hover {
		color: #0f172a;
	}

	/* Buttons */
	.btn-primary,
	.btn-secondary,
	.btn-card {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.35rem;
		border-radius: 9999px;
		font-weight: 650;
		text-decoration: none;
		transition:
			background-color 140ms ease,
			border-color 140ms ease,
			color 140ms ease,
			transform 140ms ease;
	}
	.btn-primary {
		background: #152030;
		color: #ffffff;
		padding: 0.625rem 1.2rem;
		font-size: 0.9375rem;
	}
	.btn-primary:hover {
		background: #2f3948;
	}
	.btn-primary.btn-sm {
		padding: 0.425rem 0.95rem;
		font-size: 0.8125rem;
	}
	.btn-secondary {
		background: #ffffff;
		color: #152030;
		border: 1px solid #cbd5e1;
		padding: 0.625rem 1.2rem;
		font-size: 0.9375rem;
	}
	.btn-secondary:hover {
		border-color: #64748b;
		background: #f8fafc;
	}
	.btn-card {
		background: #152030;
		color: #ffffff;
		padding: 0.5rem 0.95rem;
		font-size: 0.84rem;
	}
	.btn-card:hover {
		background: #2f3948;
	}

	a:focus-visible,
	summary:focus-visible {
		outline: 2px solid #0284c7;
		outline-offset: 3px;
	}

	/* Main */
	.guide-main {
		padding-block: 2.25rem 3.5rem;
	}

	/* Hero */
	.hero {
		max-width: 44rem;
		margin-bottom: 1.75rem;
	}
	.pill-row {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin-bottom: 0.85rem;
	}
	.pill {
		font-size: 0.75rem;
		font-weight: 650;
		letter-spacing: 0.01em;
		color: #334155;
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 9999px;
		padding: 0.2rem 0.65rem;
	}
	h1 {
		font-size: clamp(1.75rem, 4vw, 2.4rem);
		line-height: 1.18;
		font-weight: 800;
		letter-spacing: -0.02em;
		color: #0f172a;
		margin: 0 0 0.75rem;
	}
	.lead {
		font-size: 1.05rem;
		color: #475569;
		margin: 0;
	}

	/* 2x2 Task Cards */
	.tasks-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
	}
	.task-card {
		display: flex;
		flex-direction: column;
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 1rem;
		padding: 1.25rem;
		box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
		transition:
			border-color 150ms ease,
			box-shadow 150ms ease,
			transform 150ms ease;
	}
	.task-card:hover {
		border-color: #cbd5e1;
		box-shadow: 0 8px 20px rgba(15, 23, 42, 0.06);
		transform: translateY(-1px);
	}
	.task-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: 0.85rem;
	}
	.task-icon {
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 0.625rem;
		font-size: 0.95rem;
	}
	.accent-slate .task-icon {
		background: #f1f5f9;
		color: #334155;
	}
	.accent-blue .task-icon {
		background: #e0f2fe;
		color: #0369a1;
	}
	.accent-teal .task-icon {
		background: #ccfbf1;
		color: #0f766e;
	}
	.accent-amber .task-icon {
		background: #fef3c7;
		color: #b45309;
	}
	.task-time {
		font-size: 0.75rem;
		font-weight: 600;
		color: #64748b;
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 9999px;
		padding: 0.15rem 0.55rem;
	}
	.task-card h2 {
		font-size: 1.125rem;
		line-height: 1.3;
		font-weight: 750;
		color: #0f172a;
		margin: 0 0 0.45rem;
	}
	.task-card p {
		font-size: 0.925rem;
		color: #475569;
		margin: 0 0 1.1rem;
		flex: 1;
	}
	.task-footer {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.65rem;
		padding-top: 0.85rem;
		border-top: 1px solid #f1f5f9;
	}
	.task-guides {
		display: flex;
		flex-wrap: wrap;
		gap: 0.75rem;
	}
	.anchor-link {
		font-size: 0.8125rem;
		font-weight: 600;
		color: #475569;
		text-decoration: none;
	}
	.anchor-link:hover {
		color: #0f172a;
		text-decoration: underline;
		text-underline-offset: 3px;
	}

	/* 3-step micro strip */
	.flow-strip {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.75rem;
		list-style: none;
		padding: 1rem 1.15rem;
		margin: 1.25rem 0 0;
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 0.875rem;
	}
	.flow-strip li {
		display: flex;
		align-items: flex-start;
		gap: 0.65rem;
		margin: 0;
	}
	.flow-num {
		display: grid;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
		border-radius: 9999px;
		background: #152030;
		color: #ffffff;
		font-size: 0.75rem;
		font-weight: 700;
		flex-shrink: 0;
		margin-top: 0.1rem;
	}
	.flow-strip strong {
		display: block;
		font-size: 0.875rem;
		color: #0f172a;
	}
	.flow-strip div span {
		display: block;
		font-size: 0.8rem;
		color: #64748b;
		line-height: 1.4;
	}

	.examples-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
		margin-top: 0.9rem;
		font-size: 0.85rem;
	}
	.examples-label {
		color: #64748b;
		font-weight: 600;
	}
	.examples-bar a {
		color: #0f172a;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.examples-bar a:hover {
		color: #0369a1;
	}

	/* Chapter Jump Nav */
	.chapter-nav {
		margin-top: 2.25rem;
		padding: 1rem 1.25rem;
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 0.875rem;
	}
	.chapter-nav-title {
		display: block;
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #64748b;
		margin-bottom: 0.65rem;
	}
	.chapter-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.chapter-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.35rem 0.75rem;
		border-radius: 9999px;
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		font-size: 0.84rem;
		font-weight: 600;
		color: #1e293b;
		text-decoration: none;
	}
	.chapter-pill:hover {
		background: #152030;
		border-color: #152030;
		color: #ffffff;
	}
	.chapter-pill:hover .chapter-num {
		color: #cbd5e1;
	}
	.chapter-num {
		font-family: var(--codeFont, monospace);
		font-size: 0.72rem;
		color: #64748b;
	}

	/* Chapters */
	.chapter {
		margin-top: 2.25rem;
		padding: 1.75rem;
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 1rem;
		scroll-margin-top: 4.5rem;
	}
	.chapter-header {
		margin-bottom: 1rem;
	}
	.eyebrow {
		font-size: 0.78rem;
		font-weight: 700;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #64748b;
		margin: 0 0 0.25rem;
	}
	.chapter h2 {
		font-size: 1.4rem;
		line-height: 1.25;
		font-weight: 750;
		color: #0f172a;
		margin: 0 0 0.5rem;
	}
	.chapter-intro {
		color: #475569;
		margin: 0;
	}
	.chapter p a,
	.step-list a {
		color: #0369a1;
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.chapter p a:hover,
	.step-list a:hover {
		color: #0c4a6e;
	}

	.step-list {
		padding-left: 1.35rem;
		margin: 1rem 0;
		list-style: decimal;
	}
	.step-list li {
		margin-bottom: 0.55rem;
		padding-left: 0.2rem;
	}

	.checklist {
		list-style: none;
		padding: 0;
		margin: 1rem 0;
		display: grid;
		gap: 0.5rem;
	}
	.checklist li {
		position: relative;
		padding-left: 1.5rem;
	}
	.checklist li::before {
		content: '✓';
		position: absolute;
		left: 0;
		font-weight: 800;
		color: #0f766e;
	}

	/* Mini Cards (Chapter 2) */
	.mini-cards {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.75rem;
		margin: 1rem 0;
	}
	.mini-card {
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 0.75rem;
		padding: 0.9rem 1rem;
	}
	.mini-card h3 {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.95rem;
		font-weight: 700;
		color: #0f172a;
		margin: 0 0 0.35rem;
	}
	.mini-card p {
		font-size: 0.875rem;
		color: #475569;
		margin: 0;
	}

	/* Collapsible Deep Dives */
	.deep-dive {
		margin-top: 1rem;
		padding: 0.75rem 1rem;
		background: #f8fafc;
		border: 1px solid #e2e8f0;
		border-radius: 0.75rem;
		font-size: 0.92rem;
	}
	.deep-dive summary {
		cursor: pointer;
		font-weight: 650;
		color: #0f172a;
	}
	.deep-dive p {
		margin: 0.6rem 0 0;
		color: #475569;
	}

	/* Screenshots */
	.shot-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
		margin-top: 1.25rem;
	}
	.shot {
		margin: 1.25rem 0 0;
	}
	.shot-grid .shot {
		margin-top: 0;
	}
	.shot a {
		display: block;
		overflow: hidden;
		border-radius: 0.625rem;
		border: 1px solid #e2e8f0;
		background: #f8fafc;
	}
	.shot img {
		display: block;
		width: 100%;
		height: auto;
	}
	.shot figcaption {
		margin-top: 0.45rem;
		font-size: 0.8125rem;
		color: #64748b;
		line-height: 1.5;
	}
	.shot-hint {
		margin-left: 0.35rem;
		color: #94a3b8;
	}

	/* Footer Invitation */
	.invitation {
		margin-top: 2.5rem;
		padding: 1.75rem;
		background: #ffffff;
		border: 1px solid #e2e8f0;
		border-radius: 1rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1.25rem;
	}
	.invitation-copy {
		max-width: 34rem;
	}
	.invitation h2 {
		font-size: 1.35rem;
		font-weight: 750;
		color: #0f172a;
		margin: 0 0 0.45rem;
	}
	.invitation p {
		margin: 0.35rem 0;
		color: #475569;
	}
	.beer-note {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		color: #92400e !important;
		background: #fef3c7;
		border-radius: 0.5rem;
		padding: 0.35rem 0.65rem;
		margin-top: 0.65rem !important;
		font-size: 0.9rem;
	}
	.invitation-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.65rem;
	}

	@media (max-width: 780px) {
		.tasks-grid,
		.flow-strip,
		.mini-cards,
		.shot-grid {
			grid-template-columns: 1fr;
		}
		.chapter {
			padding: 1.25rem;
		}
	}
	@media (max-width: 600px) {
		.shell {
			width: calc(100% - 1.5rem);
		}
		.topbar-actions .nav-link {
			display: none;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.guide {
			scroll-behavior: auto;
		}
		.task-card,
		.btn-primary,
		.btn-secondary,
		.btn-card {
			transition: none;
		}
	}
</style>
