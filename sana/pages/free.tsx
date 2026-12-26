export const Free = () => (
	<>
		<p>Plussalla saat:</p>
		<ul>
			<li>kolme kertaa enemmän tekoälyn käyttöä päivässä, eivätkä muut käyttäjät koskaan vie sitä sinulta</li>
			<li>pidemmät käännökset, enintään 12000 merkkiä, ja 5 kieltä lisää</li>
			<li>käännöksen merkitys ja käännöshistoria</li>
		</ul>
		<p>Maksu hoidetaan Stripen kautta, ja tilauksen voi perua milloin vain.</p>
		<form method="post" action="/tili/tilaa" class="row">
			<button type="submit" name="kausi" value="kk">2 € / kk</button>{" "}
			<button type="submit" name="kausi" value="v">20 € / vuosi</button>
		</form>
		<p class="fine">Tilaamalla hyväksyt <a href="/ehdot">käyttöehdot</a>. Hinnat sisältävät arvonlisäveron.</p>
	</>
);
