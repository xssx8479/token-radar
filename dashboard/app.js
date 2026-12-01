// Token Radar's dashboard (radar-2). It reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a filterable table, a per-protocol detail view, the
// live-token set and the model itself, with a sandbox that re-runs the model in the page.
// No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = {
    q: '', category: 'all', chain: 'all', watchlist: false, minTvl: 0,
    tab: 'board', sort: 'implied', dir: -1, selected: null,
    gw: 0.5, mr: 0.4, cs: 1, sandbox: false
  };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (Math.round(n * 100) / 100).toFixed(2) + 'x'; }

  // The model in one function, run in the page: the same arithmetic board.json carries, so the
  // page can check a row and the sandbox can re-rank the board. At the shipped constants
  // (growth weight 0.5, maturity range 0.4, category scale 1) it reproduces board.json exactly.
  function impliedOf(row, gw, mr, cs) {
    var growthMult = 1 + (row.growth_pct / 100) * gw;
    var age = row.age_days === null || row.age_days === undefined ? DATA.model.unknown_age_days : row.age_days;
    var maturity = (1 - mr) + (Math.min(Math.max(age, 0), DATA.model.maturity_days) / DATA.model.maturity_days) * mr;
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * cs * growthMult * maturity * row.chain_multiplier));
  }
  function sandboxRows() {
    return DATA.rows.map(function (r) {
      var copy = {};
      for (var k in r) copy[k] = r[k];
      copy.implied_value_usd = impliedOf(r, state.gw, state.mr, state.cs);
      return copy;
    }).sort(function (a, b) {
      return b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
    }).map(function (r, i) { r.rank = i + 1; return r; });
  }
  function boardRows() { return state.sandbox ? sandboxRows() : DATA.rows; }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: category, chains, TVL and
  // age decide the actions, the capital, the hold and every cost and time. The board's head
  // carries verified plans instead: FARM_OVERRIDES names each protocol's own vaults, pages and
  // mechanics, checked against its docs in December 2026. The same table lives in lib/model.ts.
  var FARM_OVERRIDES = {
    'steakhouse-financial': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into Steakhouse Prime USDC on Base in the Morpho app and keep the vault shares.', cost: '$' + capital + ' of capital and about $1 of Base gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into Steakhouse High Yield USDC on Base, a different Steakhouse vault with wider collateral.', cost: '$' + Math.round(capital / 2) + ' of capital and about $1 of Base gas', time: '10 minutes' },
      { text: 'Repeat the position in Steakhouse Prime Instant USDC on Ethereum, so the wallet holds Steakhouse vaults on two chains.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '15 minutes' }
    ]; } },
    'gauntlet': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into Gauntlet USDC Prime on Base in the Morpho app and keep the vault shares.', cost: '$' + capital + ' of capital and about $1 of Base gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into Gauntlet USDT Prime on Base, so the wallet holds a second Gauntlet vault in another asset.', cost: '$' + Math.round(capital / 2) + ' of capital and about $1 of Base gas', time: '10 minutes' },
      { text: 'Repeat the main position in Gauntlet USDC Prime on Ethereum, so the wallet holds Gauntlet vaults on two chains.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '15 minutes' }
    ]; } },
    'veda': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + " of USDC into Kraken Earn's stablecoin vault, which runs on Veda BoringVaults, and keep the receipt token.", cost: '$' + capital + ' of capital and about $8 of gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into a different Veda-powered vault through the same partner app, such as a BTC vault.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '10 minutes' },
      { text: 'Do not deposit again just before you want out: each deposit re-locks the whole Veda position for a short vault-configured period.', cost: 'nothing but the wait', time: '5 minutes to check' }
    ]; } },
    'usdd': { steps: function (capital) { return [
      { text: 'Swap $' + capital + ' of USDT for USDD 1:1 through the Peg Stability Module on Tron, keeping TRX in the wallet for Tron energy fees.', cost: '$' + capital + ' of capital and a little TRX for energy', time: '15 minutes to set up' },
      { text: 'Supply the USDD to JustLend DAO on Tron so it earns the supply rate.', cost: 'the $' + capital + ' stays supplied', time: '10 minutes' },
      { text: "Stake a second tranche of USDD through JustLend DAO's staking, checking the live rate before anything locks.", cost: '$' + Math.round(capital / 2) + ' of capital and a little TRX for energy', time: '10 minutes' }
    ]; } },
    'upshift': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into an Upshift vault on Ethereum at app.upshift.finance and keep the receipt token.', cost: '$' + capital + ' of capital and about $8 of gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into a different Upshift vault on Ethereum, such as an RWA vault, to show varied use.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '10 minutes' },
      { text: "Read the vault's withdrawal terms before depositing: some Upshift vaults settle redemptions days after you ask.", cost: 'nothing but the read', time: '5 minutes' }
    ]; } },
    'bittensor-dtao': { steps: function (capital) { return [
      { text: 'Buy TAO on an exchange and withdraw it to a Talisman or SubWallet wallet on the Bittensor network.', cost: '$' + capital + ' of capital and the exchange withdrawal fee', time: '20 minutes to set up' },
      { text: "Stake the TAO into a subnet through the wallet's dTAO staking flow; the TAO buys that subnet's alpha token in its on-chain pool.", cost: 'the $' + capital + ' stays staked, plus about 0.05% in pool fees', time: '10 minutes' },
      { text: 'Stake a second, smaller amount into the root network (subnet 0) to keep part of the position in plain TAO.', cost: '$' + Math.round(capital / 2) + ' of capital and a little TAO for fees', time: '10 minutes' }
    ]; } },
    'nonce-capital': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into a Nonce Capital Morpho vault on Ethereum in the Morpho app and keep the vault shares.', cost: '$' + capital + ' of capital and about $8 of gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into Midas liquidRESERVE on Optimism, a vault Nonce Capital curates, to hold a second chain.', cost: '$' + Math.round(capital / 2) + ' of capital and about $1 of gas', time: '10 minutes' },
      { text: "Check the vault's withdrawable share in the Morpho app before adding more: only idle cash pays out in one transaction.", cost: 'nothing but the check', time: '5 minutes' }
    ]; } },
    'onre': { holdDays: 60, steps: function (capital) { return [
      { text: 'Complete OnRe\'s KYC, then deposit $' + capital + ' of USDC in the OnRe app on Solana to mint ONyc.', cost: '$' + capital + ' of capital and about 0.05 SOL for fees', time: '20 minutes to set up' },
      { text: 'Lend the ONyc on Kamino to earn the lending rate and a points multiplier on top of the reinsurance yield.', cost: 'the $' + capital + ' stays lent, plus a little SOL for fees', time: '10 minutes' },
      { text: 'Check the ONyc NAV weekly: it rises as premiums accrue, so the token count stays flat while its value grows.', cost: 'nothing but the check', time: '5 minutes a week' }
    ]; } },
    'opentrade': { steps: function (capital) { return [
      { text: 'Complete OpenTrade\'s KYC, then deposit $' + capital + ' of USDC into the Flexible Term USD Vault (XTBT) on Avalanche.', cost: '$' + capital + ' of capital and about $1 of gas', time: '20 minutes to set up' },
      { text: 'Time any withdrawal before the 6pm GMT cut-off so it is repaid the same day.', cost: 'nothing but the timing', time: '5 minutes to check' },
      { text: 'Deposit a second tranche into the USDC Money Market Fund Vault (XMMF) on Ethereum for a different underlying.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '10 minutes' }
    ]; } },
    'plume-vaults': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into a Nest vault on Ethereum, such as nTBILL or nALPHA, and keep the vault token.', cost: '$' + capital + ' of capital and about $8 of gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into a different Nest vault, such as nOPAL (BlackOpal LiquidStone II), for a different underlying.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '10 minutes' },
      { text: 'Check the redemption window before depositing: most Nest vaults redeem in 1-4 days, but some take up to 90 days.', cost: 'nothing but the check', time: '5 minutes' }
    ]; } },
    'rockawayx': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into RockawayX USDC Prime (rxUSDCp) on Morpho on Ethereum and keep the shares.', cost: '$' + capital + ' of capital and about $8 of gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into RockawayX USDC Yield (rxUSDCy) on Morpho for RWA-backed collateral exposure.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '10 minutes' },
      { text: 'Deposit a third tranche into the RockawayX RWA USDC vault on Kamino on Solana for reinsurance and payment-credit yield.', cost: '$' + Math.round(capital / 2) + ' of capital and a little SOL for fees', time: '15 minutes' }
    ]; } },
    'symbiotic': { steps: function (capital) { return [
      { text: 'Stake ETH on Lido to get stETH, then wrap it to wstETH: Symbiotic vaults take wstETH, not stETH.', cost: '$' + capital + ' of capital and about $10 of gas', time: '15 minutes to set up' },
      { text: 'Deposit the wstETH into a Symbiotic vault on Ethereum in the Symbiotic app and keep the position.', cost: 'the $' + capital + ' stays restaked and about $8 of gas', time: '10 minutes' },
      { text: 'Route a second tranche through Mellow to earn both Mellow Points and Symbiotic Points on the same deposit.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '10 minutes' }
    ]; } },
    'hyperithm': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into Hyperithm USDC Apex on Monad in the Morpho app and keep the vault shares.', cost: '$' + capital + ' of capital and about $1 of gas', time: '15 minutes to set up' },
      { text: 'Deposit a second tranche into the Saturn USDC vault on Monad, also curated by Hyperithm.', cost: '$' + Math.round(capital / 2) + ' of capital and about $1 of gas', time: '10 minutes' },
      { text: 'Open a second Hyperithm position on Ethereum as well, where it also curates vaults, so the wallet spans two chains.', cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '15 minutes' }
    ]; } },
    'k3-capital': { steps: function (capital) { return [
      { text: 'Deposit $' + capital + ' of USDC into a K3 Capital Morpho vault on Monad in the Morpho app and keep the vault shares.', cost: '$' + capital + ' of capital and about $1 of gas', time: '15 minutes to set up' },
      { text: "Deposit a second tranche into K3's ETH Maxi vault on Ethereum for wstETH and weETH-backed lending.", cost: '$' + Math.round(capital / 2) + ' of capital and about $8 of gas', time: '10 minutes' },
      { text: "Check the fee on the vault's Morpho page before depositing: K3 takes about 5-10% of the yield as a performance fee.", cost: 'nothing but the check', time: '5 minutes' }
    ]; } },
    'hive-protocol': { steps: function (capital) { return [
      { text: 'Bridge BTC to B² (BSquared) and stake it in Hive at hive.bsquared.network to earn B2 rewards.', cost: '$' + capital + ' of capital and the bridge fee', time: '20 minutes to set up' },
      { text: 'Stake B2 tokens as well: Hive also pays rewards for staking B2.', cost: 'a little B2 and the staking transaction', time: '10 minutes' },
      { text: 'Keep a little B2 in the wallet for B² network fees, and note the 1-day lock when you unstake.', cost: 'nothing but the B2 for fees', time: '5 minutes' }
    ]; } }
  };
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function secondChainOf(p) { return p.chains && p.chains.length > 1 ? p.chains[1] : null; }
  function capitalFor(p) {
    if (p.tvl_usd >= 5e9) return 250;
    if (p.tvl_usd >= 1e9) return 150;
    if (p.tvl_usd >= 1e8) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 30;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and borrow a small amount against it, then repay.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and swap through it once.';
    if (c.indexOf('yield') >= 0) return 'Deposit $' + capital + ' of USDC into ' + name + "'s highest-TVL vault on " + chain + ' and keep the shares.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC into ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt token.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis trading') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedged position.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the vault shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield-bearing asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy active.';
    if (c.indexOf('liquid staking') >= 0) return 'Stake $' + capital + ' through ' + name + ' on ' + chain + ' and hold the liquid staking receipt.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + " and use its main feature once.";
  }
  function secondActionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase();
    var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply a second, smaller deposit to ' + name + ' on ' + chain + ' so the wallet shows two separate positions.';
    if (c.indexOf('dex') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Swap $' + Math.max(10, Math.round(capital / 5)) + ' through ' + name + ' on ' + chain + ' in a separate transaction.';
    if (c.indexOf('bridge') >= 0) return 'Bridge a second, smaller amount back through ' + name + ' so the wallet has activity in both directions.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('basis trading') >= 0) return 'Close the first position on ' + name + ' and open a second one at a different size.';
    return 'Use a second feature of ' + name + ' on ' + chain + ', such as its vote, referral or rewards page, once.';
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var second = secondChainOf(p);
    var capital = capitalFor(p);
    var over = FARM_OVERRIDES[p.slug];
    var hold = over && over.holdDays ? over.holdDays : holdDaysFor(p.age_days);
    var steps = [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' }
    ];
    if (over) {
      steps = steps.concat(over.steps(capital));
    } else {
      steps.push(
        { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
        { text: secondActionFor(p, capital, chain), cost: 'about $' + (capital >= 150 ? 6 : 3) + ' of gas', time: '10 minutes' }
      );
      if (second !== null) {
        steps.push({ text: 'Repeat the main position on ' + second + ' as well, so the wallet is active on two of ' + p.name + "'s chains.", cost: '$' + Math.max(25, Math.round(capital / 2)) + ' of capital and about $4 of gas', time: '15 minutes' });
      } else {
        steps.push({ text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' });
      }
    }
    steps.push(
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: 'If ' + p.name + ' runs a points or rewards page, check it weekly and finish its free social or referral tasks.', cost: 'no fee for the off-chain tasks', time: '10 minutes a week' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' }
    );
    return steps.map(stepText);
  }

  function readHash() {
    var params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    if (params.get('q')) state.q = params.get('q');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watchlist') === '1') state.watchlist = true;
    if (params.get('minTvl')) state.minTvl = parseInt(params.get('minTvl'), 10) || 0;
    if (params.get('tab')) state.tab = params.get('tab');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('gw')) { state.gw = parseFloat(params.get('gw')); state.sandbox = true; }
    if (params.get('mr')) { state.mr = parseFloat(params.get('mr')); state.sandbox = true; }
    if (params.get('cs')) { state.cs = parseFloat(params.get('cs')); state.sandbox = true; }
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watchlist) params.set('watchlist', '1');
    if (state.minTvl) params.set('minTvl', String(state.minTvl));
    if (state.tab !== 'board') params.set('tab', state.tab);
    if (state.selected) params.set('p', state.selected);
    if (state.sandbox) { params.set('gw', String(state.gw)); params.set('mr', String(state.mr)); params.set('cs', String(state.cs)); }
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  var WATCHLIST = {};
  DATA.watchlist.forEach(function (slug) { WATCHLIST[slug] = true; });

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    return boardRows().filter(function (r) {
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (state.watchlist && !WATCHLIST[r.slug]) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', null, 'Source ', el('b', { text: 'DefiLlama' })),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function lede() {
    var top = DATA.rows[0];
    return el('section', { class: 'lede' },
      el('h1', { text: 'Every pre-token protocol, ranked by what its token would be worth' }),
      el('p', null,
        'The watchlist is the floor: ', el('b', { text: String(DATA.watchlist_size) + ' protocols' }),
        ' with at least $50M of TVL and no token on record. The early radar adds ',
        el('b', { text: String(DATA.early_size) + ' more' }),
        ' below that floor, down to $5M of TVL. Each row is valued the way the market already values live tokens in its own category. ',
        el('b', { text: 'Implied value is a model, not a promise, and never a prediction that a token launches.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.rows.filter(function (r) { return WATCHLIST[r.slug]; }).length + ' / ' + DATA.watchlist_size }), el('small', { text: 'every watchlist slug is ranked' })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows' }), el('b', { text: String(DATA.board_size) }), el('small', { text: DATA.early_size + ' early rows below the floor' })),
        el('div', { class: 'fact' }, el('span', { text: 'Top implied value' }), el('b', { text: top ? fmtUsd(top.implied_value_usd) : 'n/a' }), el('small', { text: top ? top.name : '' })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token set aside' }), el('b', { text: String(DATA.live_size) }), el('small', { text: 'shown at market cap, not modelled' }))
      )
    );
  }

  function topChart() {
    var top = DATA.rows.slice(0, 10);
    var max = (top[0] && top[0].implied_value_usd) || 1;
    var rows = top.map(function (r) {
      return el('div', { class: 'bar-row' },
        el('span', { class: 'nm' }, el('b', { text: r.name }), el('span', { text: '#' + r.rank })),
        el('div', { class: 'bar-track', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
        el('span', { class: 'val', text: fmtUsd(r.implied_value_usd) })
      );
    });
    return el('section', { class: 'chart' },
      el('h2', { text: 'Top 10 by implied value' }),
      el('p', { class: 'sub', text: 'The board\u2019s head: the ten pre-token protocols the model values highest, on the snapshot\u2019s own figures.' }),
      rows
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var catSel = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c + ' (' + DATA.rows.filter(function (r) { return (r.category || 'Other') === c; }).length + ')', selected: c === state.category ? 'selected' : null }); })
    );
    catSel.addEventListener('change', function () { state.category = catSel.value; writeHash(); render(); });
    var chainSel = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSel.addEventListener('change', function () { state.chain = chainSel.value; writeHash(); render(); });
    var tvlSel = el('select', { id: 'minTvl', 'aria-label': 'Minimum TVL' },
      el('option', { value: '0', text: 'Any TVL' }),
      el('option', { value: '100000000', text: 'TVL \u2265 $100M', selected: state.minTvl === 100000000 ? 'selected' : null }),
      el('option', { value: '500000000', text: 'TVL \u2265 $500M', selected: state.minTvl === 500000000 ? 'selected' : null }),
      el('option', { value: '1000000000', text: 'TVL \u2265 $1B', selected: state.minTvl === 1000000000 ? 'selected' : null })
    );
    tvlSel.addEventListener('change', function () { state.minTvl = parseInt(tvlSel.value, 10) || 0; writeHash(); render(); });
    var wl = el('input', { type: 'checkbox', id: 'watchlist', checked: state.watchlist ? 'checked' : null });
    wl.addEventListener('change', function () { state.watchlist = wl.checked; writeHash(); render(); });
    function tabBtn(tab, label) {
      return el('button', { type: 'button', 'aria-pressed': state.tab === tab ? 'true' : 'false', text: label, onclick: function () { state.tab = tab; state.selected = null; writeHash(); render(); } });
    }
    var shown = state.tab === 'board' ? filteredRows().length : state.tab === 'live' ? DATA.live.length : 0;
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSel),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSel),
      el('div', { class: 'field' }, el('label', { for: 'minTvl', text: 'Min TVL' }), tvlSel),
      el('label', { class: 'check', for: 'watchlist' }, wl, 'Watchlist only'),
      el('div', { class: 'tabs' }, tabBtn('board', 'Board'), tabBtn('live', 'Live token'), tabBtn('method', 'How it works')),
      el('span', { class: 'count', text: state.tab === 'method' ? DATA.board_size + ' rows scored' : shown + ' shown' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' \u25bc' : ' \u25b2' }) : null
      )
    );
  }

  function openDetail(slug) {
    state.selected = slug;
    writeHash();
    render();
    var d = document.getElementById('detail');
    if (d) d.scrollIntoView({ block: 'start' });
  }
  function closeDetail() {
    state.selected = null;
    writeHash();
    render();
  }

  function detailPanel() {
    var row = boardRows().filter(function (r) { return r.slug === state.selected; })[0]
      || DATA.rows.filter(function (r) { return r.slug === state.selected; })[0];
    if (!row) return null;
    var steps = farmSteps(row);
    var check = impliedOf(row, DATA.model.growth_weight, DATA.model.maturity_range, 1);
    var mult = DATA.category_multiples[row.category || 'Other'];
    return el('section', { class: 'panel detail', id: 'detail' },
      el('div', { class: 'detail-head' },
        el('div', null,
          el('span', { class: 'kicker', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (state.sandbox ? ' \u00b7 sandbox rank' : '') + (WATCHLIST[row.slug] ? ' \u00b7 watchlist' : ' \u00b7 early radar') }),
          el('h2', { text: row.name }),
          el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + ' \u00b7 first listed ' + (row.listed_at || 'unknown') })
        ),
        el('button', { class: 'button close', type: 'button', text: 'Close', onclick: closeDetail })
      ),
      el('div', { class: 'detail-section' },
        el('h3', { text: 'Implied value, and how it is built' }),
        el('div', { class: 'equation' },
          el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
          el('div', null, el('span', { text: '7-day growth' }), el('b', { text: fmtPct(row.change_7d) })),
          el('div', null, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
          el('div', null, el('span', { text: 'Category multiple' }), el('b', { text: fmtMult(row.category_multiple) })),
          el('div', null, el('span', { text: 'Growth x maturity x chains' }), el('b', { text: fmtMult(row.growth_multiplier) + ' \u00b7 ' + fmtMult(row.maturity_multiplier) + ' \u00b7 ' + fmtMult(row.chain_multiplier) })),
          el('div', { class: 'hero' }, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) }))
        ),
        el('p', null,
          'The category multiple is the median market-cap-to-TVL ratio of the ',
          el('b', { text: String(row.comparables) + ' live-token ' + (row.category || 'Other') + ' protocols' }),
          ' in this snapshot' + (mult && mult.comparables < DATA.model.min_comparables ? ', falling back to the global median of ' + fmtMult(DATA.global_multiple) : '') +
          '. The page recomputes this row as ' + fmtUsd(check) +
          (check === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') +
          ' It records no token; that is the snapshot\u2019s record, not proof it has none.'
        )
      ),
      el('div', { class: 'detail-section' },
        el('h3', { text: 'Farm plan' }),
        el('ol', { class: 'steps' }, steps.map(function (s) {
          var at = s.indexOf(' Cost: ');
          var action = at >= 0 ? s.slice(0, at) : s;
          var tail = at >= 0 ? s.slice(at + 1) : '';
          return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
        })),
        el('p', { text: 'Two different on-chain actions, a weekly cadence and a hold window are what most airdrop snapshots reward. Never pay anyone to claim: a real claim costs gas, never a fee to a stranger.' + (FARM_OVERRIDES[row.slug] ? ' Steps 2\u20134 name this protocol\u2019s own vaults and pages, checked against its docs in December 2026.' : ' This plan follows the standard template for its category, chains, TVL and age.') })
      )
    );
  }

  function boardTable() {
    var list = sortedRows(filteredRows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watchlist = false; state.minTvl = 0; writeHash(); render(); } })
      ));
    }
    var max = (DATA.rows[0] && DATA.rows[0].implied_value_usd) || 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') + (WATCHLIST[r.slug] ? ' \u00b7 watchlist' : '') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols, strongest implied value first. Select a row for its model breakdown and farm plan.' + (state.sandbox ? ' Sandbox values are live: they are not the submitted board.' : '') }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', { tabindex: '0' },
        el('td', null, el('span', { class: 'status live', text: 'already trades' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: r.mcap_tvl === null ? 'n/a' : fmtMult(r.mcap_tvl) })
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. Their market-cap-to-TVL ratios are the comparables the board\u2019s category multiples come from.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Mcap / TVL' }))),
          tbody
        )
      )
    );
  }

  function methodTab() {
    var m = DATA.model;
    var cats = Object.keys(DATA.category_multiples).sort(function (a, b) {
      return DATA.category_multiples[b].multiple - DATA.category_multiples[a].multiple;
    });
    var multRows = cats.map(function (c) {
      var v = DATA.category_multiples[c];
      return el('tr', null,
        el('td', { text: c }),
        el('td', { class: 'num', text: fmtMult(v.multiple) }),
        el('td', { class: 'num', text: String(v.comparables) }),
        el('td', { class: 'num', text: v.comparables >= m.min_comparables ? 'category median' : 'global fallback' })
      );
    });
    function slider(id, label, min, max, step, value, oninput) {
      var out = el('output', { for: id, text: String(value) });
      var input = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(value) });
      input.addEventListener('input', function () { out.textContent = input.value; oninput(parseFloat(input.value)); });
      return el('div', { class: 'field' }, el('label', { for: id, text: label }), input, out);
    }
    return el('div', null,
      el('section', { class: 'panel' },
        el('h2', { text: 'How implied value is computed' }),
        el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
        el('div', { class: 'formula' },
          'implied = round( tvl_usd \u00d7 categoryMultiple \u00d7 (1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 \u00d7 ' + m.growth_weight + ') \u00d7 (' + m.maturity_floor + ' + min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + ' \u00d7 ' + m.maturity_range + ') \u00d7 (1 + 0.03 \u00d7 min(chains \u2212 1, 5)) )'
        ),
        el('p', { class: 'sub', text: 'TVL and seven-day growth come from the snapshot. Age is the time since the protocol was first listed, the best record of how long it has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. The category multiple is the median market-cap-to-TVL ratio of live-token protocols in that category (at least ' + m.min_comparables + ' of them, else the global median of ' + fmtMult(DATA.global_multiple) + '), clamped to ' + m.multiple_floor + '\u2013' + m.multiple_cap + '. The early radar is every other pre-token protocol below the watchlist floor that is not a wrapped, staked or bridged product of a token that already trades; the live-token protocols are set aside with their market caps shown.' })
      ),
      el('section', { class: 'panel' },
        el('h2', { text: 'Try the model yourself' }),
        el('p', { class: 'sub', text: 'Move a slider and the board re-ranks live, with the same function. Sandbox values are yours to explore: they are not the submitted board. Reset returns to the board as submitted.' }),
        el('div', { class: 'sandbox' },
          slider('gw', 'Growth weight', 0, 1, 0.05, state.gw, function (v) { state.gw = v; state.sandbox = true; writeHash(); render(); }),
          slider('mr', 'Maturity range', 0, 0.8, 0.05, state.mr, function (v) { state.mr = v; state.sandbox = true; writeHash(); render(); }),
          slider('cs', 'Category scale', 0.5, 2, 0.05, state.cs, function (v) { state.cs = v; state.sandbox = true; writeHash(); render(); })
        ),
        el('button', { class: 'button', type: 'button', text: 'Reset to the submitted board', onclick: function () { state.gw = 0.5; state.mr = 0.4; state.cs = 1; state.sandbox = false; state.tab = 'board'; writeHash(); render(); } })
      ),
      el('section', { class: 'panel' },
        el('h2', { text: 'Category multiples from this snapshot' }),
        el('p', { class: 'sub', text: 'Median market-cap-to-TVL of the live-token protocols in each category. Thin categories fall back to the global median.' }),
        el('div', { class: 'table-wrap' },
          el('table', { class: 'mult-table' },
            el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'Multiple' }), el('th', { scope: 'col', text: 'Live protocols' }), el('th', { scope: 'col', text: 'Source' }))),
            el('tbody', null, multRows)
          )
        ),
        el('p', { class: 'note', text: 'Data: ' + DATA.source + '. A protocol on this board records no token in that snapshot; that is the record, not proof it has none, and nothing here predicts whether or when a token launches. Farm plans for the board\u2019s top protocols name their own vaults and pages, checked against their docs; every other row follows one template from its category, chains, TVL and age.' })
      )
    );
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    if (state.tab === 'board') shell.appendChild(topChart());
    shell.appendChild(controls());
    if (state.sandbox && state.tab === 'board') {
      shell.appendChild(el('div', { class: 'banner' },
        el('span', { text: 'Sandbox on: growth weight ' + state.gw + ', maturity range ' + state.mr + ', category scale ' + state.cs + '. The board below is re-ranked live and is not the submitted board.' }),
        el('button', { type: 'button', text: 'Reset', onclick: function () { state.gw = 0.5; state.mr = 0.4; state.cs = 1; state.sandbox = false; writeHash(); render(); } })
      ));
    }
    var detail = state.selected ? detailPanel() : null;
    if (detail) shell.appendChild(detail);
    if (state.tab === 'board') shell.appendChild(boardTable());
    else if (state.tab === 'live') shell.appendChild(liveTable());
    else shell.appendChild(methodTab());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    // A deep link lands on what it names: a detail link opens on the protocol, a filtered link
    // on the controls and the first rows. Only the first render scrolls, so typing in the
    // search box never yanks the page.
    if (firstRender) {
      firstRender = false;
      var target = null;
      if (state.selected) target = document.getElementById('detail');
      else if (state.category !== 'all' || state.chain !== 'all' || state.q || state.minTvl || state.watchlist) target = document.querySelector('.controls');
      if (target) target.scrollIntoView();
    }
  }

  var firstRender = true;

  // The watchlist set comes from the snapshot itself, carried in data.js.
  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.selected) closeDetail();
  });
})();
