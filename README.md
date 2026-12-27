<p>
    <a href="https://s.aapelix.dev">
        <img src="./sana/web/img/logo.png" width="150" height="150" alt="aaropus logo" />
    </a>
</p>

<h1>aaropus</h1>

<p>readme work in progress...</p>

## party games

Three games to play with friends, each in a room of its own: Piirrä ja arvaa,
Rikkinäinen puhelin and Valesaukko. The rules are in `party/src`, what the
browser shows in `party/web`, and the worker with a durable object for each
room in `cloudflare/party`. `make party` starts them on port 8789, without the
dictionary.

The words are in `party/text`: `topics.txt` has a line for each level of each
topic, `draw.txt` those that have no topic, `traits.txt` more topics for
Valesaukko, and `ideas.txt` the parts of the sentences for Rikkinäinen puhelin.

The tunes are made up in the browser: `party/web/tune.ts` writes the notes
in one of the styles of `party/web/styles.ts`, with an order of parts from
`party/web/form.ts` and melodies from `party/web/melody.ts`.
`party/web/hand.ts` lets the players stray a little from the beat, and
`party/web/music.ts` plays the notes with the instruments in
`party/web/instruments.ts`.

## todo:

- crossword pähkinä
- better readme
- plus: casual / formal switch
- plus: AI rewrite + dialects in tyhmennys
- plus: proofreading
- plus: flashcards + inflection drills from lists
- plus: several lists, notes, streaks
- plus: export lists to Anki / CSV
- plus: advanced search + CSV export
- plus: rhymes by syllables, near rhymes
- plus: otter hat badge, themes, early access
- plus?: suggest new words & examples, a good on page form
- update terms + tili page as plus grows
- better domain? or no

sources to add, best first:

- Wikipedia: more than 5 sentences per article (CC BY-SA 4.0)
- [Tieteen termipankki](https://tieteentermipankki.fi): definitions of terms (CC BY-SA 3.0, check exceptions)
- [YSO](https://finto.fi/yso/fi/): new words, related terms (CC BY 4.0)
