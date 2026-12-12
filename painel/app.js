const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

let lojaId = null;
let produtos = [];
let editandoId = null;

const $ = (id) => document.getElementById(id);
const moeda = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

// Evita que um texto digitado vire HTML na tela (proteção contra XSS)
function esc(texto) {
  const div = document.createElement("div");
  div.textContent = texto ?? "";
  return div.innerHTML;
}

function toast(msg, erro = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = "toast" + (erro ? " toast-erro" : "");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add("oculto"), 3000);
}

function mostrar(tela) {
  for (const nome of ["login", "lojas", "painel"]) {
    $("tela-" + nome).classList.toggle("oculto", tela !== nome);
  }
  window.scrollTo(0, 0);
}

// ===== LOGIN =====
$("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("login-erro").textContent = "";
  const { error } = await db.auth.signInWithPassword({
    email: $("login-email").value.trim(),
    password: $("login-senha").value,
  });
  if (error) {
    $("login-erro").textContent = "E-mail ou senha incorretos.";
    return;
  }
  iniciar();
});

$("btn-sair").addEventListener("click", async () => {
  await db.auth.signOut();
  mostrar("login");
});

let lojas = [];
let papel = null;

// Cor própria de cada loja, calculada a partir do nome (sempre a mesma)
function corDaLoja(nome) {
  let h = 0;
  for (const c of String(nome)) h = (h * 31 + c.codePointAt(0)) % 360;
  return h;
}

async function iniciar() {
  const { data: { session } } = await db.auth.getSession();
  if (!session) return mostrar("login");

  // Só as lojas vinculadas ao usuário logado, com o papel dele em cada uma
  const { data, error } = await db.rpc("minhas_lojas_detalhes");
  if (error || !data?.length) {
    toast("Seu usuário não está vinculado a nenhuma loja.", true);
    await db.auth.signOut();
    return mostrar("login");
  }

  lojas = data;
  mostrarLojas();
}

// ===== ESCOLHA DA LOJA =====
async function mostrarLojas() {
  mostrar("lojas");
  const gerente = lojas.some((l) => l.papel === "gerente");
  $("lojas-resumo").textContent = lojas.length === 1
    ? "Você tem acesso a 1 loja."
    : `Você tem acesso a ${lojas.length} lojas.`;

  desenharLojas({}, gerente);

  // Números de cada loja (o RLS devolve só as lojas do usuário)
  const { data } = await db.from("produtos").select("loja_id, ativo, estoque(quantidade)");
  const resumo = {};
  for (const p of data ?? []) {
    const r = (resumo[p.loja_id] ??= { ativos: 0, emFalta: 0 });
    if (!p.ativo) continue;
    r.ativos++;
    const est = Array.isArray(p.estoque) ? p.estoque[0] : p.estoque;
    if (Number(est?.quantidade ?? 0) === 0) r.emFalta++;
  }
  desenharLojas(resumo, gerente);
}

function desenharLojas(resumo, gerente) {
  const carregando = Object.keys(resumo).length === 0;
  const cartoes = lojas.map((l) => {
    const r = resumo[l.id] ?? { ativos: 0, emFalta: 0 };
    const numeros = carregando
      ? '<span class="loja-num">Carregando…</span>'
      : `<span class="loja-num"><strong>${r.ativos}</strong> ${r.ativos === 1 ? "produto à venda" : "produtos à venda"}</span>
         <span class="loja-num ${r.emFalta ? "alerta" : ""}"><strong>${r.emFalta}</strong> em falta</span>`;
    return `
      <button class="loja" style="--h:${corDaLoja(l.nome)}" data-loja="${esc(l.id)}">
        <span class="loja-letra" aria-hidden="true">${esc(l.nome.trim().charAt(0).toUpperCase())}</span>
        <span class="loja-nome">${esc(l.nome)}</span>
        <span class="loja-papel">${l.papel === "gerente" ? "Você é gerente" : "Você é atendente"}</span>
        <span class="loja-numeros">${numeros}</span>
      </button>`;
  });
  if (gerente) {
    cartoes.push(`
      <button class="loja loja-nova" id="btn-nova-loja">
        <span class="loja-mais" aria-hidden="true">+</span>
        <span class="loja-nome">Cadastrar nova loja</span>
        <span class="loja-papel">Outra unidade da rede, com produtos e equipe próprios</span>
      </button>`);
  }
  $("grade-lojas").innerHTML = cartoes.join("");
}

$("grade-lojas").addEventListener("click", (e) => {
  const cartao = e.target.closest("button");
  if (!cartao) return;
  if (cartao.id === "btn-nova-loja") return abrirNovaLoja();
  selecionarLoja(cartao.dataset.loja);
});

function selecionarLoja(id) {
  const loja = lojas.find((l) => l.id === id) ?? lojas[0];
  lojaId = loja.id;
  papel = loja.papel;

  $("nome-loja").textContent = loja.nome;
  $("selo-loja").textContent = loja.nome.trim().charAt(0).toUpperCase();
  $("selo-loja").style.setProperty("--h", corDaLoja(loja.nome));
  $("papel-usuario").textContent = papel === "gerente" ? "Gerente da loja" : "Atendente da loja";
  $("btn-usuarios").classList.toggle("oculto", papel !== "gerente");

  $("busca").value = "";
  mostrar("painel");
  carregarProdutos();
}

$("btn-trocar-loja").addEventListener("click", mostrarLojas);
$("btn-sair-lojas").addEventListener("click", () => $("btn-sair").click());

// ===== PRODUTOS =====
async function carregarProdutos() {
  const { data, error } = await db
    .from("produtos")
    .select("id, nome, descricao, unidade, preco, ativo, estoque(quantidade)")
    .eq("loja_id", lojaId)
    .order("nome");

  if (error) return toast("Erro ao carregar produtos.", true);

  produtos = data.map((p) => {
    const est = Array.isArray(p.estoque) ? p.estoque[0] : p.estoque;
    return { ...p, quantidade: est?.quantidade ?? 0 };
  });
  renderizar();
}

function renderizar() {
  const termo = $("busca").value.trim().toLowerCase();
  const lista = produtos.filter((p) => p.nome.toLowerCase().includes(termo));

  $("vazio").classList.toggle("oculto", lista.length > 0);
  $("lista-produtos").innerHTML = lista.map((p) => `
    <tr class="${p.ativo ? "" : "inativo"}">
      <td><strong>${esc(p.nome)}</strong><br><small>${esc(p.descricao)}</small></td>
      <td>${esc(p.unidade)}</td>
      <td class="num">${moeda.format(p.preco)}</td>
      <td class="num ${Number(p.quantidade) === 0 ? "zerado" : ""}">${numero.format(p.quantidade)}</td>
      <td><span class="tag ${p.ativo ? "ok" : "off"}">${p.ativo ? "Ativo" : "Inativo"}</span></td>
      <td><button class="btn pequeno" data-editar="${p.id}">Editar</button></td>
    </tr>`).join("");
}

$("busca").addEventListener("input", renderizar);

$("lista-produtos").addEventListener("click", (e) => {
  const id = e.target.dataset.editar;
  if (id) abrirModal(produtos.find((p) => p.id === id));
});

// ===== MODAL =====
$("btn-novo").addEventListener("click", () => abrirModal(null));
$("btn-cancelar").addEventListener("click", () => $("modal-produto").close());

function abrirModal(p) {
  editandoId = p?.id ?? null;
  $("modal-titulo").textContent = p ? "Editar produto" : "Novo produto";
  $("p-nome").value = p?.nome ?? "";
  $("p-descricao").value = p?.descricao ?? "";
  const unidade = p?.unidade ?? "un";
  if (![...$("p-unidade").options].some((o) => o.value === unidade)) {
    $("p-unidade").add(new Option(unidade, unidade)); // unidade vinda da importação
  }
  $("p-unidade").value = unidade;
  $("p-preco").value = p?.preco ?? "";
  $("p-estoque").value = p?.quantidade ?? 0;
  $("p-ativo").checked = p?.ativo ?? true;
  $("modal-produto").showModal();
}

$("form-produto").addEventListener("submit", async (e) => {
  e.preventDefault();

  const dados = {
    nome: $("p-nome").value.trim(),
    descricao: $("p-descricao").value.trim() || null,
    unidade: $("p-unidade").value,
    preco: Number($("p-preco").value),
    ativo: $("p-ativo").checked,
  };
  const quantidade = Number($("p-estoque").value);
  let produtoId = editandoId;

  if (editandoId) {
    const { error } = await db.from("produtos").update(dados).eq("id", editandoId);
    if (error) return toast("Erro ao salvar o produto.", true);
  } else {
    const { data, error } = await db
      .from("produtos")
      .insert({ ...dados, loja_id: lojaId })
      .select("id")
      .single();
    if (error) return toast("Erro ao criar o produto.", true);
    produtoId = data.id;
  }

  const { error: erroEstoque } = await db
    .from("estoque")
    .upsert({ produto_id: produtoId, loja_id: lojaId, quantidade }, { onConflict: "produto_id" });
  if (erroEstoque) return toast("Produto salvo, mas houve erro no estoque.", true);

  $("modal-produto").close();
  toast("Produto salvo! O robô já usa os dados novos.");
  carregarProdutos();
});

iniciar();
