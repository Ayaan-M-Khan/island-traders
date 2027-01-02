/* dialogs.js: every question and every page of text that covers the board.
 *
 * DIALOGS lists them by name. An entry says what is inside (html) and when it makes sense (fits).
 * COMMANDS says what the buttons do. Everything else is shared by all of them:
 *
 *   show(), drop()   open and close one, hold the game, and put the keyboard back
 *   paint()          bring an open dialog up to date, touching only what changed
 *   sync()           after every move: close what is over, open what the game has to ask
 *   act()            make a move. An online guest has to wait until the host has confirmed it
 *
 * While an `info` dialog is open the rivals wait. Online nobody can, so a question then comes on
 * top of it. A `must` dialog has no way out but an answer. lobby.js adds the dialog for online
 * rooms with add(), and uses the same parts.
 *
 * On a small screen styles.css makes a sheet of each: at the lower edge of a phone held upright, at
 * the right edge of one on its side. What has a close button in its head can be swiped away as well.
 *
 * 1 words and markup   2 choosing cards   3 trading   4 what the game asks   5 menu, settings and
 * questions   6 rules   7 result   8 the list   9 commands   10 opening, closing, updating
 * 11 sheets: swiping, the keyboard of a phone, more to scroll to   12 setting up
 */
(function (IT) {
  'use strict';

  const S = IT.State, { help } = IT.Rules, { svg } = IT.Icons, { card } = IT.CardArt, RES = IT.RESOURCES;
  const RESULT_DELAY = 900;             // milliseconds, so that the winning move is seen first
  const OFFER_SECONDS = ((IT.Room.times || {}).offer || 30000) / 1000;      // online, an offer waits this long
  const PATIENCE = 8000;                // milliseconds a guest waits for the host to confirm a move

  /* The same questions as in styles.css: is a dialog a sheet, where does it lie, and is there only
   * room for half of the trading at a time? */
  const small = matchMedia('(max-width: 999px), (max-height: 520px)'), upright = matchMedia('(orientation: portrait)');
  const narrow = matchMedia('(max-width: 599px), (max-width: 999px) and (orientation: landscape), (max-height: 520px)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let game = null, state = null, root = null;
  const shown = [];                     // open dialogs, the topmost last: { name, box, opener, draft, busy }
  let draft = {};                       // what has been picked in the topmost, and `news` to show with it
  let acting = false;                   // is a button here making a move at this moment?
  let announced = null, timer = null;   // the game whose result has been shown, and the wait for it
  let celebrateTimer = null;            // removes transient confetti DOM after the burst finishes

  /* ---- 1. Words and markup ---------------------------------------------------------------- */

  const list = new Intl.ListFormat('en-GB');      // a, b and c
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
  const escape = text => String(text).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const title = r => IT.RES_INFO[r].name, low = r => title(r).toLowerCase();
  const sum = bundle => RES.reduce((n, r) => n + (bundle[r] || 0), 0);
  const some = bundle => list.format(RES.filter(r => bundle[r]).map(r => bundle[r] + ' ' + low(r)));

  /* Names may come from other people, so they are escaped here, once, for all the markup below. */
  const mine = id => id === game.seat;
  const nameOf = id => escape(mine(id) ? 'You' : state.players[id].name);
  const names = ids => list.format(ids.map(nameOf));
  const me = () => state.players[game.seat], rivals = () => state.players.filter(p => !mine(p.id));
  /* Who decides in this room. At a table of the server that can be anybody, and change. */
  const host = () => nameOf(Math.max(0, ((IT.Room.info() || {}).seats || []).findIndex(s => s.host)));
  const visiting = () => !!state.online && !IT.Room.leads();        // somebody else decides
  /* Is there a game to lose? Not before somebody has landed. */
  const begun = () => state.phase !== 'over' && (!!state.online || Object.keys(state.buildings).length > 0);

  const off = yes => (yes ? ' aria-disabled="true"' : '');
  const button = (command, text, look = '', more = '') =>
    `<button class="btn ${look}" type="button" data-do="${command}"${more}>${text}</button>`;
  const crest = id => `<span class="seat" style="--pc:${IT.SEATS[id].color}">${svg('outpost')}</span>`;

  const TIMED = ['trade', 'discard', 'steal', 'surge'];      // they cover the clock on the page
  /* A dialog that opens by itself has a picture where the others have a close button, and its
   * title takes the keyboard: a key meant for the game must not answer a question unread. */
  const head = (name, text, picture) => `
    <div class="dialog-head"><h2 id="${name}-title"${picture ? ' tabindex="-1" autofocus' : ''}>${text}</h2>${TIMED.includes(name) ? IT.UI.clock(game.seat) : ''}
      ${picture || button('close', svg('close'), 'quiet', ' aria-label="Close"')}</div>`;
  const body = (...parts) => `<div class="dialog-body">${parts.join('')}</div>`;
  const foot = (...parts) => `<div class="dialog-foot">${parts.join('')}</div>`;

  /* A line of text that can carry news: what just happened, or why a move was refused. */
  function line(look, text, where) {
    const news = draft.news && draft.news.where === where;
    return `<p class="${look}${news ? ' news' : ''}" role="status">${news ? escape(draft.news.text) : text}</p>`;
  }

  /* One choice out of a few, as a row of radio buttons. options: [value, text, reason it is not possible] */
  const seg = (key, label, now, options, locked) => `
      <div class="seg" role="radiogroup" ${label}>${options.map(([value, text, not]) =>
        `<label><input type="radio" id="${key}-${value}" name="${key}" value="${value}"${now === value ? ' checked autofocus' : ''}${
          locked || not ? ' disabled' : ''}><span>${text}</span></label>`).join('')}</div>`;
  const radios = (key, name, hint, now, options, locked) => `
    <div class="field"><div class="field-name" id="f-${key}">${name}</div><div class="field-hint" id="h-${key}">${hint}</div>${
      seg(key, `aria-labelledby="f-${key}" aria-describedby="h-${key}"`, now, options, locked)}</div>`;
  /* Yes or no: a switch. The whole row is its label. */
  const flip = (key, name, hint, now, locked) => `
      <label class="field switch"><span class="field-name">${name}</span><span class="field-hint">${hint}</span>
        <input type="checkbox" role="switch" name="${key}"${now ? ' checked' : ''}${locked ? ' disabled' : ''}></label>`;

  /* These choices leave the keyboard where it is when the dialog opens. */
  const still = html => html.replaceAll(' autofocus', '');

  /* One resource card, and a row of them lying side by side. */
  const face = (r, n) => `<span class="res-pic">${svg(r)}</span>` +
    (n === undefined ? '' : `<b class="res-num">${n}</b>`) + `<span class="res-name">${title(r)}</span>`;
  const look = (r, n, more = '') => `class="res-card${n > 9 ? ' many' : ''}${more}" style="--rc:${IT.RES_INFO[r].color}"`;
  const cards = bundle => `<ul class="bundle">${RES.filter(r => bundle[r]).map(r =>
    `<li ${look(r, bundle[r])} data-pile="${Math.min(3, bundle[r] - 1)}">${face(r, bundle[r])}</li>`).join('')}</ul>`;

  /* ---- 2. Choosing cards -------------------------------------------------------------------- */

  /* A number with a minus and a plus. `key` is its place in the draft, such as "give.timber".
   * A pointer uses the buttons. The keyboard stops once, at the number: arrows or digits. */
  function stepper(key, label, n, max) {
    const step = (by, word, stuck) => `<button class="step${by > 0 ? ' more' : ''}" type="button" tabindex="-1"
      data-do="step:${by}" aria-label="${word}: ${label}"${off(stuck)}></button>`;
    return `<span class="stepper${n ? ' on' : max ? '' : ' stuck'}">${step(-1, 'One less', n <= 0)}
      <span class="step-num" role="spinbutton"${max ? ' tabindex="0" autofocus' : ''} data-key="${key}" aria-label="${label}"
        aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${n}">${n}</span>${step(1, 'One more', n >= max)}</span>`;
  }

  /* One line per resource: its picture, its name with small print, then whatever `fill` adds. */
  const rows = fill => `<ul class="steps">${RES.map(r => {
    const [small, ...more] = fill(r);
    return `<li style="--rc:${IT.RES_INFO[r].color}"><span class="res-pic">${svg(r)}</span>
      <span class="step-what"><b>${title(r)}</b><small>${small}</small></span>${more.join('')}</li>`;
  }).join('')}</ul>`;

  /* Choose exactly `due` cards. `about` returns the small print, the most there is to choose,
   * and how many little cards to draw as staying, going and coming. */
  const chooser = (due, about) => rows(r => {
    const n = draft.cards[r], [small, most, ...strip] = about(r, n), room = n + due - sum(draft.cards);
    const little = ['stay', 'go', 'come'].map((to, i) => `<i class="${to}"></i>`.repeat(strip[i])).join('');
    return [small, `<span class="strip" aria-hidden="true">${little}</span>`, stepper('cards.' + r, title(r), n, Math.min(most, room))];
  });
  const chosen = due => line('progress', `<b>${sum(draft.cards)}</b> of ${due} chosen`);

  /* ---- 3. Trading ------------------------------------------------------------------------------ */

  const myOffer = () => (state.proposal && mine(state.proposal.from) ? state.proposal : null);

  /* The market and the rivals are two halves: { id, picture, name, hint, and then main, note and go },
   * the last one being the button. Side by side each is a tray with all of it. */
  const tray = ({ id, picture, name, hint, main, note, go }) => `
    <section class="tray deal" aria-labelledby="${id}-title">
      <header class="deal-head"><span class="deal-art">${picture}</span>
        <div><h3 id="${id}-title">${name}</h3><p>${hint}</p></div></header>${main}${note}${go}
    </section>`;

  const rateOf = r => S.marketRate(state, game.seat, r);      // a port may make one resource cheaper than the others
  const crowd = () => rivals().length > 3;                   // so many that everything about them has to be short
  const payable = () => RES.filter(r => me().hand[r] >= rateOf(r));
  function market() {
    const { hand } = me(), rate = S.marketRate(state, game.seat), { pick } = draft, locked = !!myOffer(), can = payable();
    // Forget a choice that no longer works. Where there is only one, it needs no choosing.
    if (!can.includes(pick.give)) pick.give = can.length === 1 ? can[0] : null;
    if (pick.take === pick.give || !state.supply[pick.take]) pick.take = null;

    /* Five cards to choose one from, as radio buttons, or none of them while `idle`. `about`
     * returns the label, the small print, whether the card can be chosen, and the number on it. */
    const choices = (side, name, idle, about) => `
      <fieldset${idle ? ' disabled' : ''}><legend>${name}</legend><div class="choices ${side}">${RES.map(r => {
        const [label, small, open, n] = about(r);
        return `<label class="choice"><input type="radio" name="${side}" value="${r}" aria-label="${label}. ${small}"
            autofocus${pick[side] === r ? ' checked' : ''}${open ? '' : ' disabled'}>
          <span ${look(r, n, open ? '' : ' empty')}>${face(r, n)}</span>${svg('check', 'tick')}<small>${small}</small></label>`;
      }).join('')}</div></fieldset>`;

    const give = choices('give', 'You give', locked, r => {
      const open = hand[r] >= rateOf(r);
      return [`Give ${low(r)}, you hold ${hand[r]}`, open ? rateOf(r) + ' for 1' : 'Needs ' + rateOf(r), open, hand[r]];
    });
    const take = choices('take', 'You take', locked || !can.length, r => {
      const small = !state.supply[r] ? 'None left' : r === pick.give ? 'Giving' : '';
      return ['Take ' + low(r), small, !small];
    });
    const next = locked ? 'Settle your offer to the rivals first.'
      : !can.length ? 'You do not have enough cards of one kind to trade here.'
        : state.tradedThisTurn.market ? 'You already have this turn’s trade link from the market.'
          : 'Your first market trade this turn earns a trade link.';
    const ready = pick.give && pick.take, better = RES.filter(r => rateOf(r) < rate);
    return {
      id: 'market', picture: card('marketday'), name: 'Market', hint: `${rate} of a kind for any 1 other${state.marketDay ? ', for this turn' : better.length ? `, and ${IT.PORT_RATE.own} ${list.format(better.map(low))} at your port${better.length > 1 ? 's' : ''}` : ''}`,
      main: `<div class="sides">${give}${take}</div>${IT.PortDialog.wrecks()}`, note: line('deal-note', next, 'market'),
      go: button('market', ready ? `Trade ${rateOf(pick.give)} ${low(pick.give)} for 1 ${low(pick.take)}`
        : pick.give ? 'Choose what to take' : 'Choose what to give', 'deep2', off(!ready || locked))
    };
  }

  /* Put an offer together. Nobody can hand over more cards than the fullest hand holds. */
  function composer() {
    const { hand } = me(), { give, get } = draft, many = rivals().length > 1, first = nameOf(rivals()[0].id);
    for (const r of RES) give[r] = Math.min(give[r], hand[r]);
    const given = sum(give), asked = sum(get), most = Math.max(...rivals().map(S.handSize));
    const next = !most ? `${many ? 'Your rivals have' : first + ' has'} no cards right now.`
      : asked === most ? `No rival holds more than ${plural(most, 'card')}.`
        : !given && !asked ? 'Put at least one card on each side.'
          : !asked ? 'Now add what you want for it.'
            : !given ? 'Now add what you give for it.' : 'A first trade with a rival this turn earns you both a link.';
    return {
      main: `<div class="step-heads" aria-hidden="true"><b>You give</b><b>You want</b></div>` + rows(r => ['have ' + hand[r],
        stepper('give.' + r, title(r) + ' you give', give[r], get[r] ? 0 : hand[r]),
        stepper('get.' + r, title(r) + ' you want', get[r], give[r] ? 0 : get[r] + most - asked)]),
      note: line('deal-note', next, 'rivals'), go: button('ask', many ? 'Ask rivals' : 'Ask ' + first, 'jungle', off(!given || !asked))
    };
  }

  /* The offer is on the table, and the answers come in one by one. */
  function answers() {
    const { give, get, to, replies } = myOffer();
    const waiting = to.filter(id => replies[id] === undefined), yes = to.filter(id => replies[id]);
    const open = waiting.length || yes.length;
    const next = !open ? `${to.length > 1 ? 'Everyone' : nameOf(to[0])} said no. Offer more, or ask for something else.`
      : !yes.length ? `Waiting for ${names(waiting)}.`
        : waiting.length ? `${names(yes)} agreed. Trade now, or wait for ${names(waiting)}.` : 'Choose who to trade with.';
    const answer = id => (replies[id] === undefined ? '<span class="answer">Thinking it over</span>'
      : replies[id] ? button('with:' + id, crowd() ? 'Trade' : 'Trade with ' + nameOf(id), 'jungle', crowd() ? ` aria-label="Trade with ${nameOf(id)}"` : '') : '<span class="answer no">No, thanks</span>');
    return {
      main: `<h4 class="sr-only" tabindex="-1" data-home>Your offer</h4>
      <div class="swap"><div><b>You give</b>${cards(give)}</div>${svg('trade')}<div><b>You want</b>${cards(get)}</div></div>
      <ul class="answers${crowd() ? ' crowd' : ''}">${to.map(id => `<li>${crest(id)}<b>${nameOf(id)}</b>${answer(id)}</li>`).join('')}</ul>` +
        (waiting.length ? clock('to answer. After that it counts as no.') : ''),
      note: line('deal-note', next, 'rivals'), go: button('back', open ? 'Take back offer' : 'Change the offer', open ? 'quiet' : 'jungle')
    };
  }

  function trade() {
    const { links } = me(), { player, links: best } = state.network, many = rivals().length > 1;
    const hands = crowd() ? `<span class="holds">${rivals().map(p => `<span style="--pc:${IT.SEATS[p.id].color}">${nameOf(p.id)} <b>${S.handSize(p)}</b><span class="sr-only"> cards</span></span>`).join(' ')}</span>`
      : rivals().map(p => (many ? nameOf(p.id) + ' ' : '') + plural(S.handSize(p), 'card')).join(', ');
    const holder = player === null ? '' : mine(player) ? ' They are yours now.' : ` ${nameOf(player)} has them, with ${best}.`;
    const network = `<p class="links-line">${svg('link')}<span><b>${plural(links, 'trade link')}.</b> With ${IT.LINKS_FOR_RATE} or more,
          the market takes ${IT.MARKET_RATE_LINKED} for 1. The most links, at least ${IT.NETWORK_MIN}, are worth 2 points.${holder}</span></p>` + IT.PortDialog.explain();
    const halves = [market(), {
      id: 'rivals', picture: crowd() ? '' : rivals().map(p => crest(p.id)).join(''), name: many ? 'Rivals' : nameOf(rivals()[0].id), hint: hands,
      ...(myOffer() ? answers() : composer())
    }];
    if (narrow.matches) return tabs(halves, network);
    return head('trade', 'Trade') + `
      <div class="dialog-body trading"><div class="deals">${halves.map(tray).join('')}</div>${network}</div>` + foot(button('close', 'Done'));
  }

  /* On a phone one half is open at a time, with its button always in reach. The other keeps its draft. */
  function tabs(halves, network) {
    const { id, hint, main, note, go } = halves.find(half => half.id === draft.side);
    const tab = half => `<button type="button" role="tab" id="tab-${half.id}" data-do="side:${half.id}" aria-controls="half" ${
      half.id === id ? 'aria-selected="true"' : 'aria-selected="false" tabindex="-1"'}>${half.id === 'market' ? 'Market' : rivals().length > 1 ? 'Rivals' : 'Rival'}</button>`;
    return `<div class="dialog-head"><h2 id="trade-title">Trade</h2>${IT.UI.clock(game.seat)}<div class="halves" role="tablist" aria-labelledby="trade-title">${halves.map(tab).join('')}</div>
        ${button('close', svg('close'), 'quiet', ' aria-label="Close"')}</div>
      <div class="dialog-body trading"><section class="deal half" id="half" role="tabpanel" aria-labelledby="tab-${id}"><p class="half-hint">${hint}</p>${main}</section>${id === 'market' ? network : ''}</div>` +
      foot(note, go);
  }

  /* ---- 4. What the game asks --------------------------------------------------------------------- */

  /* The dialog the game cannot go on without, if it is my turn to answer. */
  function wanted() {
    const offer = state.proposal, { seat } = game;
    if (!me().human) return null;         // online, the computer is playing for me
    if (state.phase === 'discard' && state.discards[seat]) return 'discard';
    if (state.phase === 'steal' && state.current === seat) return 'steal';
    if (myOffer()) return 'trade';        // a saved game may be opened with an offer on the table
    return offer && offer.to.includes(seat) && offer.replies[seat] === undefined ? 'offer' : null;
  }

  /* Online, several people can have to answer at once. Nobody likes to wait without knowing for whom. */
  function company() {
    const others = S.waitingOn(state).filter(id => !mine(id));
    return !state.online ? '' : `<p class="company">Everyone is waiting for ${list.format(['you', ...others.map(nameOf)])}.</p>`;
  }

  /* An offer that nobody answers counts as turned down after a while. The seconds tick on by
   * themselves (see tick), and only for the eye: a screen reader hears the rule once. */
  let offer = null, offerAt = 0, ticking = null;
  const left = () => Math.max(0, OFFER_SECONDS - Math.floor((Date.now() - offerAt) / 1000));
  const clock = what => (!state.online ? '' : `<p class="clock"><b data-clock aria-hidden="true" style="--left:${left() / OFFER_SECONDS}">${left()}</b>
      <span><span aria-hidden="true">seconds left ${what}</span><span class="sr-only">An offer that nobody answers within ${OFFER_SECONDS} seconds counts as turned down.</span></span></p>`);

  function discard() {
    const { hand } = me(), due = state.discards[game.seat], name = `Hand in ${plural(due, 'card')}`;
    return head('discard', name, svg('raider')) +
      body(`<p id="discard-text">${nameOf(state.current)} rolled a 7. You hold ${sum(hand)} cards, and a raid costs
          anyone with more than ${IT.HAND_LIMIT} half of them. Choose what to lose.</p>`, company(),
      chooser(due, (r, n) => [hand[r] + ' in hand', hand[r], hand[r] - n, n, 0])) +
      foot(chosen(due), button('discard', name, 'coral', off(sum(draft.cards) !== due)));
  }

  function surge() {
    const { hand } = me(), { supply } = state, ready = sum(draft.cards) === 2;
    return head('surge', card('surge') + IT.CARDS.surge.name) +
      body('<p id="surge-text">Take any two cards from the supply. Two of the same kind are fine.</p>',
        chooser(2, (r, n) => [supply[r] ? hand[r] + ' in hand' : 'None left<span class="opt"> in the supply</span>', supply[r], hand[r], 0, n])) +
      foot(chosen(2), button('close', 'Cancel', 'quiet'),
        button('surge', ready ? 'Take ' + some(draft.cards) : 'Take 2 cards', 'jungle', off(!ready)));
  }

  function steal() {
    const victim = id => `${crest(id)}<span><b>${nameOf(id)}</b><small>${plural(S.handSize(state.players[id]), 'card')} in hand,
      ${plural(S.score(state, id).visible, 'point')}</small></span>`;
    return head('steal', 'Choose who to rob', svg('raider')) +
      body(`<div id="steal-text">${line('', 'You take one card at random.')}</div>`,
        `<div class="victims">${state.stealFrom.map(id => button('rob:' + id, victim(id), 'quiet')).join('')}</div>`);
  }

  /* A rival's offer, and what my hand would look like afterwards. */
  function incoming() {
    const { from, to, give, get } = state.proposal, { hand } = me(), who = nameOf(from);
    const lack = help.missingText(me(), get), change = r => (give[r] || 0) - (get[r] || 0);
    const row = (name, cell) => `<tr><th scope="row">${name}</th>${RES.map(cell).join('')}</tr>`;
    const now = row('You hold', r => `<td${get[r] > hand[r] ? ' class="lacking"' : ''}>${hand[r]}</td>`);
    const after = row('After', r => (!change(r) ? `<td>${hand[r]}</td>`
      : `<td class="changed">${hand[r] + change(r)} <small>(${change(r) > 0 ? '+' : '−'}${Math.abs(change(r))})</small></td>`));
    const hint = lack ? lack + ' So you cannot accept.'
      : (to.length > 1 ? `${who} asked others too, and picks one of those who agree. ` : '') +
        (state.tradedThisTurn['rival' + game.seat] ? '' : 'The trade would earn both of you a trade link.');
    return head('offer', who + ' offers you a trade', crest(from)) +
      body(`<div class="swap" id="offer-text"><div class="tray"><b>${who} gives you</b>${cards(give)}</div>
          ${svg('trade')}<div class="tray"><b>${who} wants</b>${cards(get)}</div></div>
        <table class="hands"><caption class="sr-only">Your cards</caption>
          <thead><tr><td></td>${RES.map(r => `<th scope="col">${svg(r)}${title(r)}</th>`).join('')}</tr></thead>
          <tbody>${now}${lack ? '' : after}</tbody></table>`, line('deal-note' + (lack ? ' lack' : ''), hint), company()) +
      foot(clock('to answer'), button('decline', 'Decline', 'quiet'), button('accept', 'Accept', 'jungle', off(lack)));
  }

  /* ---- 5. Menu, settings and questions --------------------------------------------------------------- */

  const LEVELS = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
  const PEOPLE = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="currentColor"><circle cx="8.500" cy="8" r="3.600"/>
      <path d="M1.800 19.500c0-4.300 2.800-6.800 6.700-6.800s6.700 2.500 6.700 6.800z"/><circle cx="16.800" cy="8.600" r="2.900"/><path d="M17 19.500c0-2.600-.8-4.700-2.300-6.200.6-.2 1.300-.3 2.100-.3 3.300 0 5.600 2.200 5.600 6.500z"/></svg>`;

  /* The first thing a new visitor sees, and the way from one game to another. */
  function menu() {
    const room = IT.Room.info(), round = Math.ceil(state.turn / state.players.length);
    const way = (command, icon, text, hint, look) => button(command, `${icon}<span>${text}<small>${hint}</small></span>`, look);
    const now = state.phase === 'over' ? 'The game is over'
      : (round ? 'Round ' + round : 'The landing') + `, you have ${plural(S.score(state, game.seat).total, 'point')}`;
    const against = `Against ${plural(game.settings.players - 1, 'computer rival')}`;
    return `<div class="menu"><div class="menu-scene" data-still="menu">${draft.scene}</div>
      <h1 id="menu-title">${IT.Logo.word({ edge: true })}<span class="sr-only">${IT.NAME}</span></h1>
      <p>Settle a small island, trade for what you lack, and be the first to reach ${state.limits.goal} points.</p>
      <div class="menu-ways">${begun() || state.online ? way('close', svg('play'), state.online ? 'Back to the Game' : 'Continue', now, 'jungle') : ''}${
        state.online ? '' : (begun() ? '' : way('quick', svg('play'), 'Play Solo', against, 'jungle')) + way('new', svg('plus'), 'New Game', 'Choose players, island and rules', 'clay')}${
        room ? way('online', PEOPLE, `Room ${escape(room.code)}`, 'Who is there, and the way out', 'deep2') : way('online', PEOPLE, 'Play Online', 'With friends, with or without bots', 'deep2')}</div>
      <div class="menu-more">${button('settings', svg('settings') + 'Settings', 'quiet')}${button('rules', svg('rules') + 'Rules', 'quiet')}${button('history', svg('log') + 'History', 'quiet')}${room || state.online ? '' : button('tutorial', svg('learn') + (draft.offer ? 'New here? Tutorial' : 'Tutorial'), draft.offer ? 'invite' : 'quiet')}${IT.Device.offer()}</div></div>`;
  }

  /* How well each rival plays, one below the other. In a room these are its bots. */
  function levels() {
    const { seats } = IT.Room.info() || {}, bots = state.players.filter(({ id }) => (state.online ? seats[id] && seats[id].kind === 'computer' : id));
    const row = ({ id, level }) => `<li>${crest(id)}<span class="rival"><b>${nameOf(id)}</b></span>${
      seg('level-' + id, `aria-label="Level of ${nameOf(id)}"`, level, LEVELS, visiting())}</li>`;
    return `<div class="field"><div class="field-name">Difficulty</div>
      <div class="field-hint">${bots.length ? 'How well each rival plays' : 'There are no bots in this game'}</div>
      ${bots.length ? `<ul class="levels">${bots.map(row).join('')}</ul>` : ''}</div>`;
  }

  function settings() {
    const open = key => game.canSet(key), now = key => (open(key) ? game.settings : state.settings)[key];
    const choose = (key, name, hint, options) => radios(key, name, hint, now(key), options, !open(key));
    const toggle = (key, name, hint) => flip(key, name, hint, now(key) !== false, !open(key));
    // Online, the room has its settings. Say who can change them, and where.
    const at = visiting() ? `only ${host()} can change the first three` : state.online ? 'changes at once, for everybody' : 'changes at once';
    const next = visiting() ? host() + ' chooses them in the waiting room' : state.online ? 'Chosen in the waiting room, between games' : 'Chosen when you start a new game';
    return head('settings', 'Settings') + body(
      `<h3 class="field-group">This game <small>${at}</small></h3>`,
      `<div class="field"><div class="field-name">Island and rules</div><div class="field-hint">${IT.House.words({ ...state.settings, goal: state.limits.goal })}<br>${next}</div></div>`,
      levels(),
      choose('pace', 'Rival pace', 'How long they pause between moves', [['relaxed', 'Relaxed'], ['normal', 'Normal'], ['fast', 'Fast']]),
      toggle('offers', 'Trade offers from rivals', 'Computer rivals may stop to offer you a trade'),
      toggle('confirm', 'Ask before placing', 'On a touch screen: one tap shows the piece, a second one places it'),
      toggle('minimap', 'Small map', 'On large islands, in a corner of the map'),
      still(choose('theme', 'Island theme', IT.Themes.THEMES[now('theme')].hint, Object.entries(IT.Themes.THEMES).map(([key, { name }]) => [key, name]))),      // the dialog begins at its top
      state.online ? '' : `<div class="settings-audio-row"><div><div class="field-name">Player colours</div><div class="field-hint">Twelve colours, and a mark for each player</div></div>${button('colors', svg('people') + 'Choose Colours', 'quiet')}</div>`,
      flip('contrast', 'High contrast', 'Stronger letters and edges, plain backgrounds', now('contrast')),
      flip('bigLabels', 'Large board labels', 'Larger numbers, port signs and player marks', now('bigLabels')),
      toggle('sound', 'Sound', 'Dice, building and trading effects'),
      toggle('cues', 'Calls for you', 'An extra call when it is your turn, and another for a trade offer'),
      toggle('keys', 'Keyboard shortcuts', 'Single keys, such as R to roll the dice'),
      `<div class="settings-audio-row"><div><div class="field-name">Mixer & island ambience</div><div class="field-hint">Volume sliders, category toggles, previews and ocean soundscape</div></div>${button('audio', svg('sound') + 'Audio Settings', 'quiet')}</div>`) +
      foot('<p class="progress">Saved as you change them</p>', visiting() || state.lesson ? '' : button('new', 'New Game', 'clay'), button('close', 'Done'));
  }

  const question = (name, ask, text, yes, label) => `<div class="dialog-head"><h2 id="${name}-title">${ask}</h2></div>` +
    body(`<p id="${name}-text">${text}</p>`) + foot(button('close', 'Keep This Game', 'quiet', ' autofocus'), button(yes, label, 'clay'));

  const confirmNew = () => question('confirmNew', 'End this game?', `It ends for everybody, and you all go back to the waiting room. There you can
    change the settings and start another game.`, 'start', 'End the Game');
  const confirmRestart = () => question('confirmRestart', 'Restart this game?', `Everything built so far will be lost.
    ${state.online ? 'Everybody plays' : 'You play'} the same island again, with fresh dice and cards.`, 'restart', 'Restart');

  /* ---- 6. Rules -------------------------------------------------------------------------------------------- */

  const items = (...all) => `<ul>${all.map(text => `<li>${text}</li>`).join('')}</ul>`;
  const steps = (...all) => `<ol>${all.map(text => `<li>${text}</li>`).join('')}</ol>`;
  function table(heads, ...lines) {
    const line = ([first, ...rest]) => `<tr><th scope="row">${first}</th>${rest.map(c => `<td>${c}</td>`).join('')}</tr>`;
    return `<table><thead><tr>${heads.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${lines.map(line).join('')}</tbody></table>`;
  }
  const price = piece => `<div class="cost">${RES.filter(r => IT.COSTS[piece][r]).map(r =>
    `<span>${svg(r)}${IT.COSTS[piece][r]} ${low(r)}</span>`).join('')}</div>`;

  const CARDS = Object.entries(IT.CARDS);
  const early = list.format(CARDS.filter(([, c]) => c.phases.includes('roll')).map(([, c]) => c.name));

  /* The numbers come from config.js and the game on the table, so this page cannot disagree with the engine. */
  const chaptersOf = ({ goal, supply, pieces, deck }, { timer = 0, wrecks = false } = {}) => [
    ['win', 'How to win', `<p>Be the first to have <b>${goal} points on your own turn</b>. If you get there during a
      rival’s turn, you win as soon as yours begins.</p>
      <p>Two to seven can play. Whoever starts a game chooses the goal: ${list.format(IT.GOALS.map(String)).replace(' and ', ' or ')} points. With more players, a higher
      goal or richer numbers there are also more cards and pieces.</p>`],

    ['island', 'The island', table(['Map size', 'Land', 'Made for'], ...Object.values(IT.MAPS).map(({ name, tiles, seats }) => [name, tiles + ' tiles', seats.join(' or ') + ' players'])) + items(
      `The size that suits the number of players is chosen for you, and you can take any other. A custom map has ${IT.TILES.least} to ${IT.TILES.most} tiles.`,
      `<b>Resource Abundance</b> decides which numbers lie on the tiles, from 0 to 100. The dice stay the same, and 7 is always the raider’s.`,
      `<b>Keep 6 and 8 apart</b> and <b>Balanced resources</b> see to it that no place and no resource gets much better numbers than the others.`) +
      table(['Abundance', 'Numbers'], ['0, Scarce', 'More 2, 3, 11 and 12. Everybody has to trade'], ['25, Classic', 'The usual set'], ['50, Abundant', 'More numbers that are rolled often'],
        ['75, Frenzy', 'Many 5, 6, 8 and 9, and more 4 and 10'], ['100, Crazy', 'Almost every tile has a number that is rolled often'])],

    ['land', 'Landing', items(
      `Everyone places two outposts, each with a road beside it, one player after the other. The second round runs backwards,
       so whoever was first also places last, and then takes the first turn.`,
      'Your second outpost pays 1 card for each resource tile around it.',
      'Two buildings may never be direct neighbours. At least one empty corner has to lie between them, now and later.')],

    ['turn', 'Your turn', steps(
      `<b>Roll the dice.</b> Every tile with that number pays 1 card to each outpost at its corners and 2 cards to each haven.
       The more dots under a number, the more often it is rolled. The Barrens never pay.`,
      '<b>Build, trade and play a card</b>, in any order. Build and trade as often as your cards allow.',
      '<b>End your turn.</b>') + `
      <p>${timer ? `<b>This game has a turn timer of ${timer} seconds.</b>` : 'A game can have a turn timer, from 30 seconds to 2 minutes.'} When the time is over, the computer does what
      has to be done and ends the turn. Against the computer the clock rests while a dialog is open.</p>
      <p>The supply holds ${supply} cards of each resource. If it cannot pay everyone in full, nobody gets that
      resource. If only one player is owed some, that player takes what is left.</p>`],

    ['build', 'Building', table(['Build', 'Cost', 'Points', 'You have'],
      ['Road', price('road'), 0, pieces.road], ['Outpost', price('outpost'), 1, pieces.outpost],
      ['Haven', price('haven'), 2, pieces.haven], ['Card', price('card'), '0 or 1', Object.values(deck).reduce((a, b) => a + b) + ' to share']) + items(
      'A road takes a free path and joins your own road, outpost or haven. You cannot carry on through a rival’s building.',
      'An outpost stands on a corner that one of your roads has reached.',
      'A haven replaces one of your outposts. That outpost goes back to your stock.')],

    ['raider', 'The raider', '<p>A 7 pays nobody. Instead:</p>' + steps(
      `Everyone with more than ${IT.HAND_LIMIT} cards hands in half, rounded down.`,
      `Whoever rolled moves the raider to another tile and takes 1 random card from a rival beside it. With several rivals
       there, they choose one.`) +
      '<p>A tile pays nothing while the raider stands on it, except to a player with a Raider Guard. The raider starts on the Barrens.</p>'],

    ['trade', 'Trading', '<p>You can trade on your own turn, after you roll.</p>' + items(
      `<b>The market</b> gives 1 card for ${IT.MARKET_RATE} of another kind, while the supply has any. With ${IT.LINKS_FOR_RATE}
       trade links or a port it asks for less, and on a Market Day for 2. You always get your best rate.`,
      `<b>Rivals</b> can be offered any cards for any others. Each says yes or no, and you choose between those who agreed.
       On their own turns they may make you offers.`,
      `<b>Trade links</b> measure your network. Your first market trade of a turn earns 1. Your first trade with each rival in
       a turn earns 1 for both of you. Links are never lost. ${IT.LINKS_FOR_RATE} of them bring the market down to ${IT.MARKET_RATE_LINKED} for 1.`) + `<div class="figures-row">${IT.PortDialog.figure('link')}</div>`],

    ['ports', 'Ports and wrecks', `<p>Ships wait along the coast. A port is open to you as soon as you have an outpost or a haven at one of its two corners. A road is not enough. Buildings keep their distance, so a port never has more than one owner.</p>` +
      `<div class="figures-row">${IT.PortDialog.figure('reach')}${IT.PortDialog.figure('rates')}</div>` +
      table(['Port', 'You give', 'You get'], ['Open to all goods', IT.PORT_RATE.any + ' of one kind', '1 of your choice'],
        ...RES.map(r => [title(r), `${IT.PORT_RATE.own} ${low(r)}`, '1 of your choice'])) + items(
      'You trade with a port like with the market, under Trade. There is nothing to choose: the best rate counts by itself.',
      'Click or tap a port on the map to see what it offers. Ports that are open to you show your color.',
      `<b>Shipwreck Traders</b> ${wrecks ? 'are in this game' : 'can be switched on for a new game'}. At a wreck somebody offers a swap of their own, such as 2 ore for 2 grain. You reach it with a
       building or a road of your own at one of its two corners.`,
      'You can use each wreck once per round. When a new round begins, every wreck has another offer.')],

    ['cards', 'Development cards', `<p>Play one card per turn, but never one you bought this turn. ${early} may also be played
      before you roll.</p>` + table(['Card', 'What it does', 'In deck'], ...CARDS.map(([type, c]) => [card(type) + c.name, c.text, deck[type]]))],

    ['points', 'Points', table(['For', 'Points'], ['Each outpost', 1], ['Each haven', 2],
      [`Longest road, at least ${IT.LONGEST_ROAD_MIN} roads`, 2], [`Largest trading network, at least ${IT.NETWORK_MIN} trade links`, 2],
      ['Each Hidden Cache', 1]) + items(
      'The longest road is one unbroken line. Side branches do not count, and a rival’s building on the line cuts it in two.',
      `On a tie, both awards stay where they are. To take one, a rival needs more. If a cut leaves several rivals tied for the
       longest road, nobody holds it for now. If one trade brings two players to the network award together, it goes to the
       player whose turn it is.`,
      'Hidden Caches stay secret until the game ends, so a rival may have more points than you can see.')],

    ['online', 'Playing online', items(
      `One person opens a room and shares its code or link. Up to ${IT.SEATS.length - 1} others join with it. Two people are enough to play.`,
      `A bot is a computer player. With “Fill empty seats with AI” switched on, bots take every seat that is left. With it
       off, only those in the room play. The host, who opened the room, can also add and remove bots one by one.`,
      'The host chooses map size, Resource Abundance, goal and timer, and everybody in the room sees the same island before the game begins.',
      'Each bot plays easy, normal or hard. The host can change that at any time, also during a game.',
      'A friend who comes late can take over from a bot. Without bots they have to wait for the next game.',
      `The game runs in the browser of the host. A reload does no harm, but if the host leaves for good, the game is over for
       everybody. Only the host can pause, restart and change the settings.`,
      'Nobody waits while you read. When the game has a question for you, it comes on top of whatever is open.',
      `An offer that gets no answer within ${OFFER_SECONDS} seconds counts as turned down.`,
      'If somebody loses the connection, the computer soon plays for them, until they are back with the same code and name.')],

    ['keys', 'Keyboard', '<p>You can turn these keys off in the settings.</p>' + table(['Key', 'Does'], ...[['R', 'Roll the dice'], ['E', 'End your turn'], ['1', 'Build a road'],
      ['2', 'Build an outpost'], ['3', 'Upgrade an outpost to a haven'], ['4', 'Buy a development card'], ['T', 'Trade'],
      ['P', 'Pause or resume (online, only the host)'], ['Esc', 'Cancel building, or close what is open']].map(([key, does]) => [`<kbd>${key}</kbd>`, does]))]
  ];

  /* The chapters stand beside the text, or in a bar above it that stays when the text scrolls. */
  const chapters = RULES => `<nav class="jump" aria-label="Chapters">${RULES.map(([id, name]) => `<button type="button" data-do="jump:${id}">${name}</button>`).join('')}</nav>`;
  const rules = () => {
    const RULES = chaptersOf(state.limits, state.settings);
    return head('rules', 'Rules') + (small.matches ? chapters(RULES) : '') + `
    <div class="dialog-body" tabindex="0" autofocus><div class="rules">${small.matches ? '' : chapters(RULES)}
      <div>${RULES.map(([id, name, html]) => `<section><h3 id="rules-${id}" tabindex="-1">${name}</h3>${html}</section>`).join('')}</div>
    </div></div>` + foot(button('close', 'Close'));
  };

  /* ---- 7. Result --------------------------------------------------------------------------------------------- */

  const SOURCES = [['outposts', 'outpost', 'Outposts'], ['havens', 'haven', 'Havens'], ['road', 'route', 'Longest road'],
    ['network', 'link', 'Trading network'], ['cache', 'card', 'Hidden caches']];
  const STATS = [['hand', 'Resources collected', p => p.stats.collected, 'Gained'], ['trade', 'Trades made', p => p.stats.trades, 'Trades'],
    ['route', 'Longest road length', p => S.roadLength(state, p.id), 'Road'], ['card', 'Cards played', p => p.played.length, 'Cards'],
    ['raider', 'Times robbed', p => p.stats.robbed, 'Robbed']];

  /* "10 points in round 19, with the longest road and 1 hidden cache." */
  function howTheyWon(id) {
    const s = S.score(state, id), some = (n, text) => (n ? [text] : []);
    const extras = [...some(s.road, 'the longest road'), ...some(s.network, 'the largest trading network'),
      ...some(s.cache, plural(s.cache, 'hidden cache'))];
    const plain = [...some(s.havens, plural(s.havens / 2, 'haven')), ...some(s.outposts, plural(s.outposts, 'outpost'))];
    return `${s.total} points in round ${Math.ceil(state.turn / state.players.length)}, ` +
      (extras.length ? 'with ' + list.format(extras) : 'from ' + list.format(plain)) + '.';
  }

  function result() {
    const { winner } = state, { color } = IT.SEATS[winner], total = id => S.score(state, id).total;
    const order = state.players.map(p => p.id).sort((a, b) => (b === winner) - (a === winner) || total(b) - total(a));
    const house = id => `<span style="--pc:${IT.SEATS[id].color}">${svg('outpost')}</span>${nameOf(id)}`;

    // A phone lays this table out as a grid. The roles keep it a table for screen readers.
    const heading = text => `<th role="columnheader" scope="col">${text}</th>`;
    const cell = (n, look) => `<td role="cell" class="${look || (n ? '' : 'none')}">${n}</td>`;
    const row = id => `<tr role="row"${id === winner ? ' class="winner"' : ''}><th role="rowheader" scope="row">${house(id)}</th>${
      SOURCES.map(([key]) => cell(S.score(state, id)[key])).join('')}${cell(total(id), 'total')}</tr>`;
    const scores = `<table class="score-table" role="table"><caption>Final scores <small>points from each source</small></caption>
      <thead role="rowgroup"><tr role="row">${heading('<span class="sr-only">Player</span>')}${
        SOURCES.map(([, icon, name]) => heading(svg(icon) + name)).join('')}${heading(svg('star') + 'Total')}</tr></thead>
      <tbody role="rowgroup">${order.map(row).join('')}</tbody></table>`;
    // With many players their names have no room side by side, so this table turns as well.
    const wide = order.length > 4, names = id => `<th scope="col">${house(id)}</th>`;
    const stats = `<table class="stats${wide ? ' turned' : ''}"><caption>Game statistics</caption>
      <thead><tr><td></td>${wide ? STATS.map(([icon, , , short]) => `<th scope="col">${svg(icon)}${short}</th>`).join('') : order.map(names).join('')}</tr></thead>
      <tbody>${wide ? order.map(id => `<tr><th scope="row">${house(id)}</th>${STATS.map(([, , value]) => `<td>${value(state.players[id])}</td>`).join('')}</tr>`).join('')
        : STATS.map(([icon, name, value]) => `<tr><th scope="row">${svg(icon)}${name}</th>${
          order.map(id => `<td>${value(state.players[id])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

    // Online, the host decides what comes next, for everybody. Or most of the others, see vote() in room.js.
    const room = (state.online && IT.Room.info()) || { seats: [] }, people = room.seats.filter(s => s.kind === 'human' && s.connected), want = people.filter(s => s.vote);
    const voted = want.some(s => s.you), again = want.length ? `${list.format(want.map(s => (s.you ? 'You' : escape(s.name))))} want${want.length === 1 && !voted ? 's' : ''} to play again (${want.length} of ${people.length})` : '';
    const next = !state.online ? [button('new', 'New Game', 'clay'), button('menu', 'Return to Menu', 'jungle')]
      : visiting() ? [`<p class="progress">${again || `Waiting for ${host()} to start another game`}</p>`, button('room-leave', 'Leave the Room', 'quiet'),
          room.watching ? '' : button('room-vote', voted ? 'Not Again' : 'Play Again', voted ? 'quiet' : 'jungle', ` aria-pressed="${voted}"`)]
        : [again && `<p class="progress">${again}</p>`, button('new', 'New Game', 'clay'), button('restart', 'Play Again Here', 'jungle'), button('online', 'Room', 'quiet')];

    return `<div class="dialog-body" tabindex="0">
        <div class="result-banner" data-still="banner">${draft.scene}</div>
        <div class="result-head"><div class="medallion" data-still="trophy">${draft.trophy}${draft.medFx || ''}</div>
          <h2 id="result-title" tabindex="-1" autofocus>${mine(winner) ? 'You win the island!' : nameOf(winner) + ' wins the island!'}</h2>
          <p id="result-text">${howTheyWon(winner)}${game.played ? ` <span class="result-time">Played for ${IT.Stats.duration(game.played)}.</span>` : ''}</p></div>
        <div class="result-tables${wide ? ' crowd' : ''}"><div class="paper">${scores}</div><div class="paper">${stats}</div></div>
        ${state.stats ? IT.Stats.html(state.stats, state.players.map(p => ({ name: mine(p.id) ? 'You' : p.name, color: IT.SEATS[p.id].color, ink: IT.SEATS[p.id].ink })), state.turn) : IT.Stats.missing}</div>` +
      foot(...next, button('close', 'View Board', 'quiet'));
  }

  /* ---- 8. The list ----------------------------------------------------------------------------------------------- */

  const always = () => true, asked = name => () => wanted() === name;
  const noCards = () => ({ cards: S.emptyHand() });
  const offered = side => ({ ...S.emptyHand(), ...(myOffer() && myOffer()[side]) });

  /* look: extra class names.   live: repaint after every move.   draft: what to start from.
   * closed: runs after it closed, whichever way that happened.
   * change, input: what a control in it does.   dismissed: runs when the player closes it.
   * again: runs when it should open and is open already. */
  const DIALOGS = {
    trade: {
      html: trade, look: 'wide', live: true, 
      draft: () => ({ pick: {}, give: offered('give'), get: offered('get'), side: !myOffer() && payable().length ? 'market' : 'rivals' }),
      fits: () => state.phase === 'main' && mine(state.current) && (!state.proposal || !!myOffer()),
      closed: () => { if (myOffer()) game.act({ type: 'cancelTrade', player: game.seat }); },
      change({ name, value }) { draft.pick[name] = value; draft.news = null; IT.Audio.playUI('select'); paint(top()); }
    },
    surge: { html: surge, live: true, draft: noCards, fits: () => !IT.Cards.playBlocker(state, { player: game.seat, card: 'surge' }) },
    discard: { html: discard, live: true, must: true, draft: noCards, fits: asked('discard') },
    steal: { html: steal, look: 'small', live: true, must: true, fits: asked('steal') },
    offer: {
      html: incoming, live: true, fits: asked('offer'),
      closed: () => { if (wanted() === 'offer') game.act({ type: 'replyTrade', player: game.seat, accept: false }); }
    },
    settings: {
      html: settings, info: true, live: true, fits: always,
      change({ name, value, type, checked }) {
        const rival = +name.split('level-')[1];
        if (rival && state.online) IT.Room.setLevel(rival, value);
        else if (rival) game.setSetting('levels', game.settings.levels.map((level, i) => (i + 1 === rival ? value : (state.players[i + 1] || { level }).level)));
        else game.setSetting(name, type === 'checkbox' ? checked : value);
        IT.Audio.playUI(type !== 'checkbox' ? 'select' : checked ? 'toggleOn' : 'toggleOff');
      }
    },
    rules: { html: rules, look: 'book', info: true, fits: always },
    menu: { html: menu, look: 'full', info: true, live: true, draft: () => ({ scene: IT.Scenes.menu(), offer: IT.Tutorial.offer() }), fits: always },
    confirmNew: { html: confirmNew, look: 'small', info: true, fits: () => !!state.online && !visiting() },
    confirmRestart: { html: confirmRestart, look: 'small', info: true, fits: () => !visiting() },
    result: {
      html: result, look: 'result', live: true, fits: () => state.phase === 'over',
      draft() {
        const { color } = IT.SEATS[state.winner], isWin = mine(state.winner);
        const medFx = IT.Celebration && !calm.matches ? IT.Celebration.renderMedallionFx(isWin) : '';
        return { scene: IT.Scenes.victory(color), trophy: IT.Scenes.trophy(color), medFx, isWin, winnerColor: color };
      }
    }
  };

  /* ---- 9. Commands -------------------------------------------------------------------------------------------------- */

  function tell(text, where) { draft.news = { text, where }; paint(top()); }

  /* Every move goes through the controller. If it is refused, the dialog shows why. `done` runs as
   * soon as the move counts. For a guest that is later, when the host has confirmed it. */
  function act(action, where, done) {
    const entry = top();
    if (entry.busy) return;
    draft.news = null;
    acting = true;
    const { ok, pending, error } = game.act({ player: game.seat, ...action });
    acting = false;
    if (pending) {
      entry.busy = { type: action.type, where, done, timer: setTimeout(() => refused('The host has not answered. Try again.'), PATIENCE) };
      paint(entry);
    } else if (ok) {
      if (done) done();
    } else if (error) {                 // no error, no news: my last move is still on its way
      IT.Audio.play('error');
      tell(error, where);
    }
  }

  /* My move has come back from the host as part of the game. */
  function confirmed(action) {
    const entry = top();
    if (!action || !mine(action.player) || !entry || !entry.busy || entry.busy.type !== action.type) return;
    const { done } = entry.busy;
    rest(entry);
    if (done) done(); else paint(entry);      // or it would go on saying that it waits for the host
  }
  /* The host said no. Returns false if no dialog was waiting for the answer. */
  function refused(text) {
    const entry = shown.find(x => x.busy);
    if (!entry) return false;
    const { where } = entry.busy;
    rest(entry);
    entry.draft.news = { text, where };
    IT.Audio.play('error');
    paint(entry);
    return true;
  }
  function rest(entry) {
    if (entry.busy) clearTimeout(entry.busy.timer);
    entry.busy = null;
  }

  const COMMANDS = {
    close() { IT.Audio.playUI('cancel'); dismiss(); },
    new: () => open('new'),
    quick() { IT.Audio.playUI('confirm'); game.newGame(); },
    start() { IT.Audio.playUI('confirm'); game.newGame(); },
    restart() { IT.Audio.playUI('confirm'); game.restart(); },
    settings: () => show('settings'),
    audio: () => show('audio'),
    rules: () => show('rules'),
    tutorial: () => IT.Tutorial.start(),
    online: () => show('online'),
    install: () => IT.Device.install(),
    menu() { drop(top()); show('menu'); },
    jump(id) {
      IT.Audio.playUI('click');
      const chapter = document.getElementById('rules-' + id);
      chapter.scrollIntoView({ block: 'start' });
      chapter.focus({ preventScroll: true });
    },

    side(id) { draft.side = id; paint(top()); middle(top().box).scrollTop = 0; mark(top()); },
    step(by, target) { IT.Audio.playUI('select'); const num = target.parentNode.querySelector('.step-num'); setNumber(num, +num.textContent + +by); },
    discard: () => act({ type: 'discard', cards: { ...draft.cards } }),
    surge: () => act({ type: 'playCard', card: 'surge', take: RES.flatMap(r => Array(draft.cards[r]).fill(r)) }),
    rob: id => act({ type: 'steal', target: +id }),
    accept: () => act({ type: 'replyTrade', accept: true }),
    decline: () => act({ type: 'replyTrade', accept: false }),

    market() {
      const { give, take } = draft.pick, { links } = me();
      act({ type: 'marketTrade', give, get: take }, 'market', () =>
        tell(`You took 1 ${low(take)}${me().links > links ? ' and earned a trade link' : ''}.`, 'market'));
    },
    ask: () => act({ type: 'proposeTrade', give: { ...draft.give }, get: { ...draft.get }, to: rivals().map(p => p.id) }, 'rivals'),
    back: () => act({ type: 'cancelTrade' }, 'rivals'),
    with(id) {
      const { give, get } = myOffer(), { links } = me();
      act({ type: 'closeTrade', with: +id }, 'rivals', () => {
        Object.assign(draft, { give: S.emptyHand(), get: S.emptyHand() });
        const both = me().links > links ? ' You both earned a link.' : '';
        tell(`${state.players[id].name} gave you ${some(get)} for ${some(give)}.${both}`, 'rivals');
      });
    }
  };

  /* The limits stand on the page already, so what a stepper shows is what it does. */
  function setNumber(num, n) {
    const [side, r] = num.dataset.key.split('.');
    draft[side][r] = Math.max(0, Math.min(+num.getAttribute('aria-valuemax'), n));
    draft.news = null;
    paint(top());
  }

  let pressed = null;                   // where the pointer went down
  let byKey = null;                     // was the keyboard used last, or a pointer? null: neither so far

  function onClick(e) {
    const { name, box } = top(), target = e.target.closest('[data-do]');
    // The backdrop belongs to the dialog element itself. Dragging text out there is not a click.
    if (e.target === box && pressed === box && !within(box, e) && (DIALOGS[name].info || (small.matches && loose(box)))) return dismiss();
    if (!target) return;
    // Enter in a text field clicks this button too. Nothing is ever sent, and a frame around the page might not allow it.
    if (target.type === 'submit') e.preventDefault();
    if (target.getAttribute('aria-disabled')) return nudge(target);
    const [verb, arg] = target.dataset.do.split(':');
    COMMANDS[verb](arg, target);
  }

  /* A greyed-out button does nothing, but the line that says what is missing speaks up. */
  function nudge(target) {
    const line = target.parentNode.querySelector('[role="status"]') || target.closest('.dialog').querySelector('[role="status"]:not(.sr-only)');
    if (!line || target.matches('.step')) return;
    line.classList.remove('nudge');
    void line.offsetWidth;              // so that the movement starts again
    line.classList.add('nudge');
  }

  function onControl({ type, target }) {
    const handler = DIALOGS[top().name][type];
    if (handler) handler(target);
  }

  const KEY_STEPS = { ArrowUp: 1, ArrowRight: 1, '+': 1, ArrowDown: -1, ArrowLeft: -1, '-': -1, Home: -99, End: 99 };
  function onKey(e) {
    if (e.key === 'Escape' && DIALOGS[top().name].must) e.preventDefault();
    if (e.key === 'Enter' && e.repeat) return e.preventDefault();      // one press, one click
    const num = e.target.closest('.step-num'), by = KEY_STEPS[e.key];
    if (by && e.target.matches('[role="tab"]')) {
      const other = e.target.parentNode.querySelector('[aria-selected="false"]');
      e.preventDefault();
      COMMANDS.side(other.dataset.do.split(':')[1]);
      return other.focus();
    }
    if (!num || e.ctrlKey || e.metaKey || e.altKey || !(by || /^\d$/.test(e.key))) return;
    e.preventDefault();
    setNumber(num, by ? +num.textContent + by : +e.key);
  }

  /* ---- 10. Opening, closing and updating ------------------------------------------------------------------------------- */

  const top = () => shown[shown.length - 1];

  /* Rivals wait while there is something to read, unless they are people. */
  const reading = () => shown.some(({ name }) => DIALOGS[name].info);
  function hold() { if (reading() !== game.held) game.hold(reading()); }

  /* What the rest of the page calls. Where there is nothing to lose, there is nothing to ask. Alone a new game begins
   * with the choice of players and island. In a room that is what the waiting room is for. */
  function open(name) {
    if (name === 'new') name = state.online ? 'confirmNew' : 'setup';
    if (name === 'confirmNew' && !begun()) return game.newGame();
    if (name === 'confirmRestart' && !begun()) return game.restart();
    show(name);
  }

  function clearCelebration(box) {
    clearTimeout(celebrateTimer);
    celebrateTimer = null;
    const scope = box || root;
    const old = scope && scope.querySelector('.result-fx');
    if (old) old.remove();
    if (box) delete box.dataset.celebration;
  }

  function launchCelebration(box, data) {
    clearCelebration(box);
    if (!IT.Celebration || calm.matches || !data) return;
    const plan = IT.Celebration.createPlan({ winnerColor: data.winnerColor, isWin: data.isWin });
    const layer = document.createElement('div');
    layer.className = 'result-fx';
    layer.dataset.mode = plan.mode;
    layer.setAttribute('aria-hidden', 'true');
    const stageH = box.clientHeight || Math.min(window.innerHeight - 32, 760);
    layer.style.setProperty('--stage-h', stageH + 'px');
    layer.innerHTML = IT.Celebration.renderMarkup(plan);
    box.dataset.celebration = plan.mode;
    box.append(layer);
    celebrateTimer = setTimeout(() => {
      if (layer.isConnected) layer.remove();
      celebrateTimer = null;
    }, plan.cleanupMs);
  }

  function show(name) {
    const d = DIALOGS[name];
    if (!d || !d.fits()) return;
    if (shown.some(x => x.name === name)) return d.again && d.again();
    draft = d.draft ? d.draft() : {};
    if (name === 'result') announced = state;
    const box = document.createElement('dialog'), opener = document.activeElement;
    box.className = 'dialog ' + (d.look || '');
    box.innerHTML = d.html();
    box.setAttribute('aria-labelledby', name + '-title');
    if (box.querySelector(`#${name}-text`)) box.setAttribute('aria-describedby', name + '-text');
    // A browser decides before a touch begins if it has to wait for the page, and onDrag() comes too late to ask
    // for that. It has to be here: a dialog lies above the page, so a listener on `root` does not count.
    box.addEventListener('touchmove', () => {}, { passive: false });
    for (const old of root.querySelectorAll('.leaving')) old.remove();      // two of a kind would share their ids
    root.append(box);
    shown.push({ name, box, draft, opener: opener && opener.dataset.do });
    box.showModal();
    mark(top());
    if (name === 'result') launchCelebration(box, draft);
    if (d.info) IT.Audio.playUI('menuOpen');
    hold();
  }

  /* `from`: how far a finger has pushed the sheet already. */
  function drop(entry, from = 0) {
    const { closed, info } = DIALOGS[entry.name];
    rest(entry);
    if (entry.name === 'result') clearCelebration(entry.box);
    shown.splice(shown.indexOf(entry), 1);
    draft = shown.length ? top().draft : {};
    entry.box.close();                  // the browser gives the focus back, if its owner still exists
    slideOut(entry.box, from);
    if (info && !shown.length) IT.Audio.playUI('menuClose');
    if (!shown.length && document.activeElement === document.body) refocus(entry.opener);
    if (closed) closed();
    hold();
  }

  /* The dashboard is redrawn while a dialog is open, so look for the same button by its command.
   * If the game wants a place on the map now, go there instead. */
  function refocus(command) {
    if (byKey === null) return;         // the page has just been opened, so nobody is anywhere yet
    const spot = document.querySelector('#board-map .pick[tabindex="0"]');
    const same = command && document.querySelector(`.game-screen [data-do="${command}"]`);
    // Whoever plays with the keyboard has to see where it is. For a pointer the page stays still.
    if (spot || same) (spot || same).focus({ preventScroll: !byKey }); else IT.UI.focusDashboard();
  }

  /* The player closes a dialog. Something the game wants to ask may have been waiting for that. */
  function dismiss(from) {
    const { name } = top();
    if (!DIALOGS[name].must) {
      drop(top(), from);
      if (DIALOGS[name].dismissed) DIALOGS[name].dismissed();
    }
    sync(state);
  }

  /* Change old markup into new, touching only what differs, so that focus, typing, scrolling and
   * hover stay where they are. A button with another command is another button: after "Ask rivals"
   * a second press must not hit "Take back offer". A picture marked data-still changes as a whole, and only if the mark
   * is another one. A slider follows only if it is marked data-live, or it would jump away under a finger. */
  const same = (a, b) => a.nodeName === b.nodeName && (a.nodeType !== 1 || (a.id === b.id && a.dataset.do === b.dataset.do));
  function morph(old, fresh) {
    const next = [...fresh.childNodes], now = [...old.childNodes].filter(node => !/^(result-fx|coach)\b/.test(node.className));      // the confetti goes on, and so does the tutorial
    while (now.length > next.length) now.pop().remove();
    next.forEach((b, i) => {
      const a = now[i];
      if (!a) return old.append(b);
      if (!same(a, b)) return a.replaceWith(b);
      if (a.nodeType !== 1) { if (a.data !== b.data) a.data = b.data; return; }
      const { still } = b.dataset;
      if (still && still === a.dataset.still) return;
      for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
      for (const { name, value } of b.attributes) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
      if ('checked' in a) a.checked = b.checked;
      if (a.dataset.live !== undefined && a.value !== b.value) a.value = b.value;
      if (still) a.replaceChildren(...b.childNodes); else morph(a, b);
    });
  }

  /* `anyway`: the window has turned or changed, and with it what a dialog looks like. */
  function paint(entry, anyway) {
    if (!entry) return;
    const { name, box } = entry;
    box.setAttribute('aria-busy', !!entry.busy);
    if (!DIALOGS[name].live && !anyway) return;
    const had = document.activeElement, inside = box.contains(had), fresh = document.createElement('div');
    // In a list, what has the focus may have moved to another row by then.
    const moved = inside && had.closest('li') && (had.id ? `[id="${had.id}"]` : `[data-do="${had.dataset.do}"]`);
    draft = entry.draft;
    fresh.innerHTML = DIALOGS[name].html();
    draft = top().draft;
    morph(box, fresh);
    mark(entry);
    if (!inside || box.contains(document.activeElement)) return;
    [moved, '[data-home]', '.step-num[tabindex]', 'h2', '.btn'].map(home => home && box.querySelector(home)).find(Boolean).focus();
  }

  /* Called after every move, and when another game has been opened. `action` is the move. */
  function sync(next, events, action) {
    const other = next !== state, had = shown.length;
    state = next;
    watchOffer();
    // An answer of mine that I did not give: the half minute is over.
    const late = action && action.type === 'replyTrade' && mine(action.player) && !acting && shown.some(x => x.name === 'offer' && !x.busy);
    for (const entry of [...shown].reverse()) if (other || !DIALOGS[entry.name].fits()) drop(entry);
    if (late) IT.UI.toast('Time is up, so the offer counts as turned down', '', 'trade');
    if (other) {
      clearTimeout(timer);
      timer = null;
      if (had) refocus();               // a new game was started from a dialog
    }
    shown.forEach(entry => paint(entry));
    confirmed(action);
    for (const { watch } of Object.values(DIALOGS)) if (watch) watch();
    if (reading() && !state.online) return;              // dismiss() comes back here afterwards
    if (wanted()) show(wanted());
    if (state.phase === 'over' && announced !== state && !timer && !state.lesson) {
      timer = setTimeout(() => { timer = null; if (!shown.length) show('result'); }, RESULT_DELAY);
    }
  }

  /* The half minute for an online offer starts when it gets here. */
  function watchOffer() {
    const key = state.online && state.proposal ? [state.turn, state.proposalsMade].join() : null;
    if (key === offer) return;
    offer = key;
    offerAt = Date.now();
    clearInterval(ticking);
    if (key) ticking = setInterval(tick, 1000);
  }
  function tick() {
    for (const node of root.querySelectorAll('[data-clock]')) {
      node.textContent = left();
      node.style.setProperty('--left', left() / OFFER_SECONDS);
    }
  }

  /* ---- 11. Sheets on small screens -------------------------------------------------------------------------------------- */

  const middle = box => box.querySelector('.dialog-body') || box;
  const loose = box => !!box.querySelector('.dialog-head [data-do="close"]');
  function within(box, { clientX: x, clientY: y }) {
    const { left, right, top, bottom } = box.getBoundingClientRect();
    return x >= left && x < right && y >= top && y < bottom;
  }

  const SLOP = 6;                    // so many pixels tell a swipe from a tap, and its direction
  const FAR = .4, FAST = .45;           // part of the sheet, and pixels per millisecond
  let swipe = null;                     // the finger on a sheet: { entry, held, by, trail, ... }
  let swiped = -Infinity;               // when a swipe ended. A click right after it is none

  const shift = (by, across) => (by ? `translate${across ? 'X' : 'Y'}(${by}${typeof by === 'number' ? 'px' : ''})` : 'none');
  function slide(box, from, to, across, time) {
    return box.animate([{ transform: shift(from, across) }, { transform: shift(to, across) }], { duration: time, easing: 'cubic-bezier(.25, .8, .35, 1)' });
  }

  /* A closed sheet slides out of sight. It is only a picture by then, and nothing waits for it. */
  function slideOut(box, from) {
    if (!small.matches || calm.matches || box.matches('.full, .result')) return box.remove();
    box.classList.add('leaving');
    box.inert = true;
    box.style.transform = '';
    slide(box, from, '100%', !upright.matches, 170).onfinish = () => box.remove();
  }

  /* What can scroll, from the finger up to the dialog. */
  function scrollers(node, box) {
    const found = [];
    for (; node && node !== box.parentNode; node = node.parentElement) {
      if (node.scrollHeight <= node.clientHeight && node.scrollWidth <= node.clientWidth) continue;
      if (/auto|scroll/.test(getComputedStyle(node).overflow)) found.push(node);
    }
    return found;
  }

  /* Touch events rather than pointer events, because only they can keep the browser from scrolling.
   * They stay with the element they began on, even when a repaint takes it off the page. */
  function onTouch(e) {
    const entry = top(), { target } = e;
    if (swipe) return letGo();          // a second finger
    if (!entry || !small.matches || e.touches.length > 1) return;
    const { box } = entry, [{ clientX: x, clientY: y }] = e.touches, across = !upright.matches, over = scrollers(target, box);
    const own = target.matches('input:not([type="radio"], [type="checkbox"])');           // it has its own use for a finger
    const onSheet = target !== box || within(box, { clientX: x, clientY: y });
    const ready = onSheet && !own && loose(box) && !target.closest('.dialog-foot') && over.every(node => (across ? node.scrollLeft : node.scrollTop) <= 0);
    swipe = { entry, target, across, x, y, by: 0, held: false, trail: [], ready, fixed: !over.length && !own };
    target.addEventListener('touchmove', onDrag, { passive: false });
    target.addEventListener('touchend', onLift);
    target.addEventListener('touchcancel', letGo);
  }

  function onDrag(e) {
    const { entry, across, x, y, ready, held, fixed, trail } = swipe, [{ clientX, clientY }] = e.touches;
    const [along, aside] = across ? [clientX - x, clientY - y] : [clientY - y, clientX - x];
    if (!held) {
      if (fixed && e.cancelable) e.preventDefault();                  // nothing to scroll here, so the page must not either
      if (!ready || Math.hypot(along, aside) < SLOP) return;
      if (!e.cancelable || along <= Math.abs(aside) || top() !== entry) { swipe.ready = false; return; }
      for (const a of entry.box.getAnimations()) a.finish();          // it may still be on its way in
      Object.assign(swipe, { held: true, start: along });
    }
    e.preventDefault();
    swipe.by = Math.max(0, along - swipe.start);
    trail.push({ by: swipe.by, time: e.timeStamp });
    entry.box.style.transform = shift(swipe.by, across);
    entry.box.style.setProperty('--away', swipe.by / (across ? entry.box.offsetWidth : entry.box.offsetHeight));
  }

  function onLift(e) {
    const { entry, across, by, held, trail } = swipe;
    if (!held) return letGo();
    e.preventDefault();                 // no click
    swiped = e.timeStamp;
    const first = trail.find(({ time }) => e.timeStamp - time < 100), speed = first ? (by - first.by) / Math.max(16, e.timeStamp - first.time) : 0;
    const far = by > FAR * (across ? entry.box.offsetWidth : entry.box.offsetHeight);
    if (top() !== entry || !(far ? speed > -FAST : speed > FAST && by > 30)) return letGo();
    release();
    dismiss(by);
  }

  /* The finger has left, or something has come in between: back into place. */
  function letGo() {
    const { entry: { box }, across, by, held } = swipe;
    release();
    if (!held) return;
    box.style.transform = '';
    box.style.removeProperty('--away');
    if (by && box.open && !calm.matches) slide(box, by, 0, across, 200);
  }
  function release() {
    const { target } = swipe;
    target.removeEventListener('touchmove', onDrag);
    target.removeEventListener('touchend', onLift);
    target.removeEventListener('touchcancel', letGo);
    swipe = null;
  }

  const EDGE = 14;                      // less than that is only the margin below the last line
  /* Say where there is more to scroll to, and in the rules which chapter it is. */
  function mark({ name, box }) {
    const { scrollTop, scrollHeight, clientHeight } = middle(box);
    box.toggleAttribute('data-above', scrollTop > 2);
    box.toggleAttribute('data-below', scrollHeight - clientHeight - scrollTop > EDGE);
    const bar = name === 'rules' && box.querySelector('.dialog > .jump');
    if (!bar) return;
    const line = middle(box).getBoundingClientRect().top + 60, ended = !box.hasAttribute('data-below');
    const read = [...box.querySelectorAll('.rules h3')].filter(h => ended || h.getBoundingClientRect().top < line).pop();
    for (const b of bar.children) {
      const here = !!read && b.dataset.do === 'jump:' + read.id.slice(6);
      if (here === b.hasAttribute('aria-current')) continue;
      if (!here) { b.removeAttribute('aria-current'); continue; }
      b.setAttribute('aria-current', 'true');
      bar.scrollLeft = b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2;
    }
  }

  /* The keyboard of a phone lies on top of the page without making it smaller. Then the sheet moves up
   * (--keyboard), stays below the part that has slid out at the top (--above), and keeps the field in view. */
  function makeRoom() {
    const { height, offsetTop, scale } = visualViewport, open = scale < 1.05 && innerHeight - height > 100;
    root.style.setProperty('--keyboard', (open ? Math.max(0, Math.round(innerHeight - height - offsetTop)) : 0) + 'px');
    root.style.setProperty('--above', (open ? Math.round(offsetTop) : 0) + 'px');
    root.classList.toggle('typing', open);
    root.classList.toggle('cramped', open && height < 260);
    if (!shown.length) return;
    if (open) reveal(document.activeElement);
    mark(top());
  }
  /* The field, with its label and the button that belongs to it if they fit. */
  function reveal(field) {
    const box = middle(top().box), view = box.getBoundingClientRect();
    if (!field || !box.contains(field) || !field.matches('input')) return;
    for (const node of [field.closest('section, .room-field') || field, field]) {
      const { top, bottom } = node.getBoundingClientRect();
      if (bottom > view.bottom - 8) box.scrollTop += bottom - view.bottom + 8;
      else if (top < view.top + 8) box.scrollTop -= view.top + 8 - top;
    }
  }

  /* ---- 12. Setting up ----------------------------------------------------------------------------------------------------- */

  function init(controller) {
    game = controller;
    root = document.createElement('div');
    document.body.append(root);
    addEventListener('keydown', () => { byKey = true; }, true);
    addEventListener('pointerdown', () => { byKey = false; }, true);
    root.addEventListener('pointerdown', e => { pressed = e.target; }, true);
    root.addEventListener('touchstart', onTouch, { passive: true });
    // The end of a swipe is neither a tap for a tooltip nor a click.
    root.addEventListener('pointerup', e => { if (swipe && swipe.held) e.stopPropagation(); }, true);
    root.addEventListener('click', e => { if (Math.abs(e.timeStamp - swiped) < 60) { e.stopPropagation(); e.preventDefault(); } }, true);
    root.addEventListener('scroll', () => { if (shown.length) mark(top()); }, true);
    // Firefox scrolls to the field by itself a little later, and then only to where a part of it can be seen. So look again.
    const look = () => { if (shown.length && root.classList.contains('typing')) reveal(document.activeElement); };
    root.addEventListener('focusin', () => { look(); requestAnimationFrame(() => requestAnimationFrame(look)); setTimeout(look, 150); });
    addEventListener('resize', () => { if (swipe) letGo(); shown.forEach(mark); });
    for (const query of [small, narrow]) query.addEventListener('change', () => shown.forEach(entry => paint(entry, true)));
    visualViewport.addEventListener('resize', makeRoom);
    visualViewport.addEventListener('scroll', makeRoom);
    root.addEventListener('click', onClick);
    root.addEventListener('change', onControl);
    root.addEventListener('input', onControl);
    root.addEventListener('keydown', onKey);
    // These two do not bubble. A browser may close a dialog without asking, or several with one Escape,
    // hence the second. By then the answer to the first may have put a new one on top.
    root.addEventListener('cancel', e => { e.preventDefault(); if (shown.length && top().box === e.target) dismiss(); }, true);
    root.addEventListener('close', e => {
      const entry = shown.find(x => x.box === e.target);
      if (!entry) return;
      drop(entry);
      if (DIALOGS[entry.name].dismissed) DIALOGS[entry.name].dismissed();
      sync(state);
    }, true);
  }

  /* One more dialog, from another file, with its own commands. */
  function add(name, dialog, commands) {
    DIALOGS[name] = dialog;
    Object.assign(COMMANDS, commands);
  }
  const parts = {
    head, body, foot, button, off, seg, radios, flip, still, crest, begun, escape, plural, list, LEVELS, dismiss, paint, morph, act, tell, line,
    draft: () => draft, entry: name => shown.find(x => x.name === name)
  };

  IT.Dialogs = { init, sync, open, isOpen: () => shown.length > 0, refused, add, parts };
})(globalThis.IT = globalThis.IT || {});
