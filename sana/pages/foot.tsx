const LINKS = { "/omat": "Omat sanat", "/tili": "Tili", "/tietoa": "Tietoa" };

export const Foot = ({ path }: { path?: string }) => (
	<footer class="foot">
		<a href="/">Etusivu</a>
		{Object.entries(LINKS).map(([to, name]) => <a href={to} aria-current={to === path ? "page" : "false"}>{name}</a>)}
		<button type="button" id="theme">
			<span class="dark">Tumma tila</span>
			<span class="light">Vaalea tila</span>
		</button>
	</footer>
);
