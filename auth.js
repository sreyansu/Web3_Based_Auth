// Simple Web3 auth utilities using MetaMask and Ethers (v6)
// This is a front-end only demo. Do NOT use as-is for production.

const AUTH_SESSION_KEY = 'web3auth.session';
const NONCE_KEY = 'web3auth.nonce';

function byId(id) { return document.getElementById(id); }

function isMetaMaskAvailable() {
  return typeof window !== 'undefined' && typeof window.ethereum !== 'undefined';
}

function ensureEthers() {
  if (typeof window.ethers === 'undefined') {
    throw new Error('Ethers not loaded.');
  }
}

function getProvider() {
  ensureEthers();
  return new ethers.BrowserProvider(window.ethereum);
}

async function getSigner() {
  const provider = getProvider();
  return await provider.getSigner();
}

async function connectWallet() {
  if (!isMetaMaskAvailable()) throw new Error('MetaMask not available');
  // Try to request permissions first so MetaMask shows the permission popup
  try {
    await window.ethereum.request({
      method: 'wallet_requestPermissions',
      params: [{ eth_accounts: {} }],
    });
  } catch (_) {
    // Ignore; some wallets or states may not support or require this
  }
  // Ensure we are on Sepolia testnet before requesting accounts
  await ensureChain(11155111);
  const accounts = await window.ethereum.request({ method: 'eth_requestAccounts' });
  if (!accounts || accounts.length === 0) throw new Error('No accounts returned');
  return ethers.getAddress(accounts[0]);
}

async function getChainId() {
  if (!isMetaMaskAvailable()) return null;
  const hex = await window.ethereum.request({ method: 'eth_chainId' });
  return parseInt(hex, 16);
}

function toHexChainId(id) {
  return '0x' + id.toString(16);
}

async function ensureChain(targetId = 11155111) {
  if (!isMetaMaskAvailable()) throw new Error('MetaMask not available');
  const current = await getChainId();
  if (current === targetId) return;
  const hexId = toHexChainId(targetId);
  try {
    await window.ethereum.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: hexId }],
    });
  } catch (e) {
    // If the chain has not been added to MetaMask
    if (e && (e.code === 4902 || e.code === -32603)) {
      // Add Sepolia by default
      if (targetId === 11155111) {
        await window.ethereum.request({
          method: 'wallet_addEthereumChain',
          params: [{
            chainId: hexId,
            chainName: 'Sepolia',
            nativeCurrency: { name: 'SepoliaETH', symbol: 'ETH', decimals: 18 },
            rpcUrls: ['https://rpc.sepolia.org'],
            blockExplorerUrls: ['https://sepolia.etherscan.io'],
          }],
        });
      } else {
        throw e;
      }
    } else {
      throw e;
    }
  }
}

async function getBalance(address) {
  const provider = getProvider();
  const bal = await provider.getBalance(address);
  return ethers.formatEther(bal);
}

function onWalletEvents({ onAccountsChanged, onChainChanged } = {}) {
  if (!isMetaMaskAvailable()) return () => {};
  const { ethereum } = window;
  const a = (accs) => onAccountsChanged && onAccountsChanged(accs);
  const c = (cid) => onChainChanged && onChainChanged(cid);
  ethereum.on('accountsChanged', a);
  ethereum.on('chainChanged', c);
  return () => {
    try { ethereum.removeListener('accountsChanged', a); } catch {}
    try { ethereum.removeListener('chainChanged', c); } catch {}
  };
}

function randomNonce() {
  // 16 bytes random hex
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return '0x' + Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
}

function buildMessage(address, nonce) {
  const ts = Math.floor(Date.now() / 1000);
  return [
    'Web3 Auth Demo Login',
    `Address: ${address}`,
    `Nonce: ${nonce}`,
    `Timestamp: ${ts}`,
    '',
    'By signing, you prove ownership of this address. No transaction will be sent.',
  ].join('\n');
}

function saveSession(session) {
  sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
}

function getSession() {
  const raw = sessionStorage.getItem(AUTH_SESSION_KEY);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

function clearSession() {
  sessionStorage.removeItem(AUTH_SESSION_KEY);
}

function createSessionFromAddress(address) {
  if (!address) throw new Error('Address required');
  const session = { address: ethers.getAddress(address), connectedAt: Date.now() };
  saveSession(session);
  return session;
}

async function signInFlow() {
  if (!isMetaMaskAvailable()) throw new Error('MetaMask not found. Install it to continue.');

  const address = await connectWallet();
  const signer = await getSigner();

  // Create or reuse a nonce for this address (local demo only)
  let nonceMap = {};
  try { nonceMap = JSON.parse(localStorage.getItem(NONCE_KEY) || '{}'); } catch { nonceMap = {}; }
  const nonce = nonceMap[address] || randomNonce();
  nonceMap[address] = nonce;
  localStorage.setItem(NONCE_KEY, JSON.stringify(nonceMap));

  const message = buildMessage(address, nonce);
  const signature = await signer.signMessage(message);

  // Verify locally
  const recovered = ethers.verifyMessage(message, signature);
  if (ethers.getAddress(recovered) !== ethers.getAddress(address)) {
    throw new Error('Signature does not match the connected address.');
  }

  // In a real app, you'd POST {address, nonce, signature} to your backend to verify and issue a JWT.
  // Here we simply store a session and redirect.
  const session = { address: ethers.getAddress(address), signedAt: Date.now(), signature };
  saveSession(session);

  // Clear used nonce (simulates single-use nonce)
  delete nonceMap[address];
  localStorage.setItem(NONCE_KEY, JSON.stringify(nonceMap));

  return session;
}

function ensureAuthed(redirectTo = 'login.html') {
  const sess = getSession();
  if (!sess) {
    window.location.href = redirectTo;
    return null;
  }
  return sess;
}

function logout(redirectTo = 'login.html') {
  clearSession();
  window.location.href = redirectTo;
}

// Expose helpers
window.Web3Auth = {
  isMetaMaskAvailable,
  connectWallet,
  getChainId,
  getBalance,
  onWalletEvents,
  createSessionFromAddress,
  signInFlow,
  getSession,
  ensureAuthed,
  logout,
};
