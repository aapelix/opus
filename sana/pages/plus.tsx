export const Plus = ({ until }: { until: string }) => (
	<>
		<p>Plus-tilauksesi on voimassa. Nykyinen jakso päättyy {until}.</p>
		<p>Voit vaihtaa maksutapaa, katsoa kuitteja tai perua tilauksen Stripessä.</p>
		<form method="post" action="/tili/hallitse"><button type="submit">Hallitse tilausta</button></form>
	</>
);
