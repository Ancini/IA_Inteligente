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

// ===== RECUPERAR SENHA =====
// O link do e-mail volta para esta página com "type=recovery" no endereço
let emRecuperacao = /type=recovery/.test(location.hash + location.search);

function mostrarFormLogin(qual) {
  for (const id of ["form-login", "form-recuperar", "form-nova-senha"]) {
    $(id).classList.toggle("oculto", id !== qual);
  }
  mostrar("login");
}

$("btn-esqueci").addEventListener("click", () => {
  $("rec-email").value = $("login-email").value.trim();
  $("rec-msg").textContent = "";
  mostrarFormLogin("form-recuperar");
});

$("rec-voltar").addEventListener("click", () => mostrarFormLogin("form-login"));

$("form-recuperar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const botao = $("rec-enviar");
  botao.disabled = true;
  const { error } = await db.auth.resetPasswordForEmail($("rec-email").value.trim(), {
    redirectTo: location.origin + location.pathname,
  });
  botao.disabled = false;
  // Mesma mensagem com ou sem conta, para não revelar quais e-mails existem
  $("rec-msg").textContent = error && /rate|limit|seconds/i.test(error.message)
    ? "Muitos pedidos seguidos. Aguarde alguns minutos e tente de novo."
    : "Se esse e-mail tiver acesso ao painel, você vai receber o link em instantes. Confira também a caixa de spam.";
});

db.auth.onAuthStateChange((evento) => {
  if (evento === "PASSWORD_RECOVERY") {
    emRecuperacao = true;
    mostrarFormLogin("form-nova-senha");
  }
});

$("form-nova-senha").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("nova-erro").textContent = "";
  const senha = $("nova-senha").value;
  if (senha !== $("nova-senha-2").value) {
    $("nova-erro").textContent = "As duas senhas não são iguais.";
    return;
  }
  const botao = $("nova-salvar");
  botao.disabled = true;
  const { error } = await db.auth.updateUser({ password: senha });
  botao.disabled = false;
  if (error) {
    $("nova-erro").textContent = /should be different|same/i.test(error.message)
      ? "A senha nova precisa ser diferente da anterior."
      : "Não foi possível salvar. Abra o link do e-mail de novo ou peça um link novo.";
    return;
  }
  emRecuperacao = false;
  history.replaceState(null, "", location.pathname);
  $("form-nova-senha").reset();
  toast("Senha alterada!");
  mostrarFormLogin("form-login");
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
  if (emRecuperacao && session) return mostrarFormLogin("form-nova-senha");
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
  // Só os administradores da rede (conferido no banco) podem cadastrar lojas novas
  const { data: admin } = await db.rpc("sou_admin_rede");
  const podeCriarLoja = admin === true;
  $("lojas-resumo").textContent = lojas.length === 1
    ? "Você tem acesso a 1 loja."
    : `Você tem acesso a ${lojas.length} lojas.`;

  desenharLojas({}, podeCriarLoja);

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
  desenharLojas(resumo, podeCriarLoja);
}

function desenharLojas(resumo, podeCriarLoja) {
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
  if (podeCriarLoja) {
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

  $("tela-painel").style.setProperty("--h", corDaLoja(loja.nome));
  $("busca").value = "";
  filtro = "todos";
  for (const b of $("resumo").querySelectorAll("[data-filtro]")) {
    b.classList.toggle("ativo", b.dataset.filtro === "todos");
    b.setAttribute("aria-pressed", b.dataset.filtro === "todos");
  }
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

const ESTOQUE_BAIXO = 5;
let filtro = "todos";

function situacao(p) {
  const q = Number(p.quantidade);
  if (!p.ativo) return "fora";
  if (q === 0) return "falta";
  if (q <= ESTOQUE_BAIXO) return "baixo";
  return "ok";
}

const passaNoFiltro = {
  todos: () => true,
  venda: (p) => p.ativo && Number(p.quantidade) > 0,
  baixo: (p) => situacao(p) === "baixo",
  falta: (p) => situacao(p) === "falta",
  fora: (p) => !p.ativo,
};

const textoVazio = {
  todos: "Nenhum produto cadastrado ainda. Use <strong>Novo produto</strong> ou <strong>Importar planilha</strong> para começar.",
  venda: "Nenhum produto à venda agora. Confira os produtos em falta ou fora do robô.",
  baixo: "Nenhum produto com estoque baixo.",
  falta: "Nada em falta. Todos os produtos ativos têm estoque.",
  fora: "Todos os produtos estão disponíveis para o robô.",
};

function renderizar() {
  // Números do resumo (sempre sobre todos os produtos da loja)
  $("r-todos").textContent = produtos.length;
  for (const f of ["venda", "baixo", "falta", "fora"]) {
    $("r-" + f).textContent = produtos.filter(passaNoFiltro[f]).length;
  }

  const termo = $("busca").value.trim().toLowerCase();
  const lista = produtos.filter((p) =>
    passaNoFiltro[filtro](p) &&
    (p.nome.toLowerCase().includes(termo) || (p.descricao ?? "").toLowerCase().includes(termo)));

  $("contagem").textContent = lista.length === produtos.length
    ? ""
    : `Mostrando ${lista.length} de ${produtos.length}`;

  const vazio = lista.length === 0;
  $("vazio").classList.toggle("oculto", !vazio);
  if (vazio) {
    $("vazio").innerHTML = termo
      ? `Nenhum produto encontrado para “${esc(termo)}”.`
      : textoVazio[filtro];
  }

  const selo = {
    ok: '<span class="situ ok">À venda</span>',
    baixo: '<span class="situ baixo">Estoque baixo</span>',
    falta: '<span class="situ falta">Em falta</span>',
    fora: '<span class="situ fora">Fora do robô</span>',
  };

  $("lista-produtos").innerHTML = lista.map((p) => {
    const s = situacao(p);
    return `
    <tr class="linha-produto ${s}" data-editar="${p.id}" tabindex="0">
      <td data-rotulo="Produto">
        <span class="prod-nome">${esc(p.nome)}</span>
        ${p.descricao ? `<span class="prod-desc">${esc(p.descricao)}</span>` : ""}
      </td>
      <td class="num" data-rotulo="Preço">
        <span class="prod-preco">${moeda.format(p.preco)}</span>
        <span class="prod-unid">por ${esc(p.unidade)}</span>
      </td>
      <td class="num" data-rotulo="Estoque"><span class="prod-qtd">${numero.format(p.quantidade)}</span></td>
      <td data-rotulo="Situação">${selo[s]}</td>
      <td class="acao"><button class="btn pequeno" data-editar="${p.id}">Editar</button></td>
    </tr>`;
  }).join("");
}

$("busca").addEventListener("input", renderizar);

$("resumo").addEventListener("click", (e) => {
  const botao = e.target.closest("[data-filtro]");
  if (!botao) return;
  filtro = botao.dataset.filtro;
  for (const b of $("resumo").querySelectorAll("[data-filtro]")) {
    const ligado = b === botao;
    b.classList.toggle("ativo", ligado);
    b.setAttribute("aria-pressed", ligado);
  }
  renderizar();
});

// A linha inteira abre a edição (clique ou Enter)
function editarDaLinha(e) {
  const alvo = e.target.closest("[data-editar]");
  if (alvo) abrirModal(produtos.find((p) => p.id === alvo.dataset.editar));
}
$("lista-produtos").addEventListener("click", editarDaLinha);
$("lista-produtos").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.matches("tr")) editarDaLinha(e);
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
