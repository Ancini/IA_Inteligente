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
  $("tela-login").classList.toggle("oculto", tela !== "login");
  $("tela-painel").classList.toggle("oculto", tela !== "painel");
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
  let salva = null;
  try { salva = localStorage.getItem("painel_loja"); } catch (_) { /* navegador sem storage */ }
  const inicial = lojas.find((l) => l.id === salva) ?? lojas[0];

  mostrar("painel");
  selecionarLoja(inicial.id);
}

function selecionarLoja(id) {
  const loja = lojas.find((l) => l.id === id) ?? lojas[0];
  lojaId = loja.id;
  papel = loja.papel;
  try { localStorage.setItem("painel_loja", lojaId); } catch (_) { /* ignora */ }

  $("nome-loja").textContent = loja.nome;
  $("papel-usuario").textContent = papel === "gerente" ? "Gerente · produtos e estoque" : "Atendente · produtos e estoque";

  const seletor = $("seletor-loja");
  seletor.innerHTML = lojas.map((l) => `<option value="${esc(l.id)}">${esc(l.nome)}</option>`).join("");
  seletor.value = lojaId;
  seletor.classList.toggle("oculto", lojas.length < 2);
  $("nome-loja").classList.toggle("oculto", lojas.length >= 2);

  const ehGerenteAqui = papel === "gerente";
  const ehGerenteEmAlguma = lojas.some((l) => l.papel === "gerente");
  $("btn-usuarios").classList.toggle("oculto", !ehGerenteAqui);
  $("btn-nova-loja").classList.toggle("oculto", !ehGerenteEmAlguma);

  $("busca").value = "";
  carregarProdutos();
}

$("seletor-loja").addEventListener("change", (e) => selecionarLoja(e.target.value));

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
