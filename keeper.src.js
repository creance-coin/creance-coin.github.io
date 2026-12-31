import {
  createPublicClient,
  createWalletClient,
  custom,
  formatUnits,
  getAddress,
  http,
  isAddress,
  parseAbi,
  parseUnits,
  toHex,
} from "viem";
import { baseSepolia } from "viem/chains";

const PURSES = "0xc4EAdc7690753b91568690A3669E3e4787c1c05D";
const DOLLAR = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";
const chain = baseSepolia;
const site = "https://sepolia.basescan.org";
const abi = parseAbi([
  "function open(address dollar, address agent, uint32 payments, uint192 most, bytes32 salt) returns (address)",
  "function pursesOf(address keeper) view returns (address[])",
  "function agent() view returns (address)",
  "function dollar() view returns (address)",
  "function payments() view returns (uint32)",
  "function most() view returns (uint192)",
  "function line(uint32 payments, uint192 most)",
  "function recall(address token)",
  "function balanceOf(address) view returns (uint256)",
  "function transfer(address to, uint256 value) returns (bool)",
  "function authorizationState(address authorizer, bytes32 nonce) view returns (bool)",
]);
const reader = createPublicClient({ chain, transport: http() });
const $ = (id) => document.getElementById(id);
let wallet, keeper;

const say = (text, bad = false) => {
  $("say").textContent = text;
  $("say").classList.toggle("bad", bad);
};
const dollars = (n) => {
  const [whole, part = ""] = formatUnits(n, 6).split(".");
  return `$${whole.replace(/\B(?=(\d{3})+$)/g, ",")}.${part.padEnd(2, "0")}`;
};
const read = (address, functionName, args = []) => reader.readContract({ address, abi, functionName, args });

/** Reads a field as millionths of a dollar, or as a whole number. */
function amount(field, whole, least = 1n) {
  let n = -1n;
  try {
    if (field.value.trim()) n = whole ? BigInt(field.value) : parseUnits(field.value, 6);
  } catch {}
  const ok = n >= least && (!whole || n < 2n ** 32n);
  field.toggleAttribute("aria-invalid", !ok);
  if (!ok) field.focus();
  return ok ? n : null;
}

/** Sends one transaction and waits for it, with the button held down meanwhile. */
async function send(button, what, address, functionName, args) {
  button.setAttribute("aria-busy", "true");
  button.disabled = true;
  try {
    say("Look it over in your wallet.");
    const { request } = await reader.simulateContract({ account: keeper, address, abi, functionName, args });
    const hash = await wallet.writeContract(request);
    say("Sent. Waiting for the network.");
    let swapped = false;
    const { status } = await reader.waitForTransactionReceipt({
      hash,
      onReplaced: ({ reason }) => (swapped = reason !== "repriced"),
    });
    if (swapped) throw new Error("That was cancelled or replaced in your wallet, so it didn’t happen.");
    if (status !== "success") throw new Error("The network turned it down.");
    say(what);
    try {
      // The network's servers can be a block apart.
      await new Promise((done) => setTimeout(done, 2000));
      await show();
    } catch {
      say(`${what} The page couldn’t read the new numbers, so load it again.`);
    }
    return true;
  } catch (e) {
    say(e.shortMessage ?? e.message, true);
    return false;
  } finally {
    button.removeAttribute("aria-busy");
    button.disabled = false;
  }
}

/** How many of today's numbers USDC would still take. An agent can use them in any order. */
async function leftToday(purse, payments) {
  const day = BigInt(Math.floor(Date.now() / 86_400_000));
  const used = await reader.multicall({
    allowFailure: false,
    batchSize: 0,
    contracts: Array.from({ length: payments }, (_, i) => ({
      address: DOLLAR,
      abi,
      functionName: "authorizationState",
      args: [purse, toHex((day << 32n) | BigInt(i), { size: 32 })],
    })),
  });
  return used.filter((u) => !u).length;
}

const link = (address) => {
  const a = document.createElement("a");
  a.href = `${site}/address/${address}`;
  a.textContent = address;
  return a;
};

async function card(address) {
  const [agent, payments, most, balance] = await Promise.all([
    read(address, "agent"),
    read(address, "payments"),
    read(address, "most"),
    read(DOLLAR, "balanceOf", [address]),
  ]);
  const el = $("purse").content.firstElementChild.cloneNode(true);
  const q = (s) => el.querySelector(s);
  const cut = payments === 0 || most === 0n;
  q(".purse__sum").textContent = dollars(balance);
  q(".purse__today").textContent = cut
    ? "The line is cut. Your agent can’t pay."
    : payments > 1000
      ? "Your agent can pay."
      : `${await leftToday(address, payments)} of ${payments} payments left today.`;
  q(".purse__at").append(link(address));
  q(".purse__agent").append(link(agent));
  q(".purse__line").textContent = cut ? "None" : `${payments} payments a day, ${dollars(most)} at most`;
  const fund = q('[data-act="fund"]'), line = q('[data-act="line"]'), recall = q(".purse__recall");
  line.payments.value = payments;
  line.most.value = formatUnits(most, 6);
  fund.addEventListener("submit", async (e) => {
    e.preventDefault();
    const n = amount(fund.amount);
    if (n === null) return say("Write an amount above zero.", true);
    await send(e.submitter, `${dollars(n)} is in the purse.`, DOLLAR, "transfer", [address, n]);
  });
  line.addEventListener("submit", async (e) => {
    e.preventDefault();
    const p = amount(line.payments, true, 0n), m = amount(line.most, false, 0n);
    if (p === null || m === null) return say("Write zero or more in both boxes.", true);
    await send(e.submitter, "The new line counts from now.", address, "line", [Number(p), m]);
  });
  recall.addEventListener("click", () =>
    send(recall, "The line is cut and the dollars are back with you.", address, "recall", [DOLLAR]),
  );
  return el;
}

async function show() {
  const all = await read(PURSES, "pursesOf", [keeper]);
  // A purse can be opened on any token. This page only knows USDC.
  const known = (await Promise.all(all.map(async (p) => [p, await read(p, "dollar")])))
    .filter(([, d]) => getAddress(d) === DOLLAR)
    .map(([p]) => p);
  const cards = await Promise.all(known.reverse().map(card));
  $("held").replaceChildren(...cards);
  $("held").hidden = cards.length === 0;
}

async function connect() {
  if (!window.ethereum) return say("This browser has no Ethereum wallet. Add one, then load the page again.", true);
  try {
    wallet = createWalletClient({ chain, transport: custom(window.ethereum) });
    const [first] = await wallet.requestAddresses();
    if ((await wallet.getChainId()) !== chain.id) {
      try {
        await wallet.switchChain({ id: chain.id });
      } catch {
        await wallet.addChain({ chain });
        await wallet.switchChain({ id: chain.id });
      }
    }
    keeper = getAddress(first);
    wallet = createWalletClient({ account: keeper, chain, transport: custom(window.ethereum) });
    $("who").textContent = keeper;
    $("connect").hidden = true;
    $("go").disabled = false;
    say("Reading your purses.");
    await show();
    say($("held").hidden ? "You have no purses yet." : "");
  } catch (e) {
    say(e.shortMessage ?? e.message, true);
  }
}

function total() {
  try {
    $("total").textContent = dollars(BigInt($("payments").value) * parseUnits($("most").value, 6));
  } catch {
    $("total").textContent = "$0.00";
  }
}

$("connect").addEventListener("click", connect);
$("open").addEventListener("input", total);
$("open").addEventListener("submit", async (e) => {
  e.preventDefault();
  const agent = $("agent").value.trim();
  const right = isAddress(agent) && BigInt(agent) !== 0n;
  $("agent").toggleAttribute("aria-invalid", !right);
  if (!right) return $("agent").focus(), say("That isn’t an address. Paste all 42 characters.", true);
  if (getAddress(agent) === keeper) return say("That’s your own address. The agent needs its own key.", true);
  const p = amount($("payments"), true), m = amount($("most"));
  if (p === null || m === null) return say("Write a number above zero in both boxes.", true);
  const salt = toHex(crypto.getRandomValues(new Uint8Array(32)));
  if (await send($("go"), "The purse is open. Put some dollars in.", PURSES, "open", [DOLLAR, agent, Number(p), m, salt]))
    $("agent").value = "";
});
total();
window.ethereum?.on?.("accountsChanged", () => location.reload());
window.ethereum?.on?.("chainChanged", () => location.reload());
