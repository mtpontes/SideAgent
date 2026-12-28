# Extensao AI Sidebar - Agente para Manipulacao de Paginas

Extensao Chrome que permite interagir com um agente de IA via Sidebar e manipular elementos da pagina atual.

## Features

- **Dois providers**: Ollama (local) e Basalt (API Anthropic local)
- **Manipulacao total do DOM**: o agente pode executar JavaScript arbitrario na pagina
- **Tool calls nativas**: clique, digitar, extrair texto, screenshot e script customizado
- **Modelos dinamicos**: lista automaticamente os modelos disponiveis em cada provider
- **Contexto de pagina**: o agente ve automaticamente a pagina onde esta

## Instalacao

1. Abra `chrome://extensions/`
2. Ative "Modo do desenvolvedor" (canto superior direito)
3. Clique em "Carregar sem compactacao"
4. Selecione a pasta `extensao-ai-sidebar`

## Uso

### Provider: Ollama

1. Instale o Ollama: https://ollama.ai
2. Instale um modelo: `ollama pull llama3.1`
3. Inicie o servidor: `ollama serve`
4. Abra a sidebar da extensao
5. Selecione "Ollama" no dropdown de provider

### Provider: Basalt

1. Basalt deve estar rodando em `http://127.0.0.1:8090`
2. Abra a sidebar da extensao
3. Selecione "Basalt" no dropdown de provider
4. O modelo sera carregado automaticamente

## Tools disponiveis

O agente pode usar as seguintes ferramentas:

- **get_page_context()**: Retorna URL, titulo, HTML da pagina
- **execute_script({code})**: Executa JavaScript arbitrario na pagina
- **click({selector})**: Clica em um elemento CSS selector
- **type({selector, text, submit})**: Digita em um campo de input
- **extract_text({selector})**: Extrai texto de um elemento
- **screenshot()**: Captura screenshot da aba visivel

## Exemplos de uso

### "Muda a cor de fundo do site para azul"

```javascript
// O agente vai executar:
document.body.style.backgroundColor = 'blue';
```

### "Clica no botao de enviar"

```javascript
// O agente vai usar a tool:
click({selector: 'button[type="submit"]'})
```

### "Extrai todos os links da pagina"

```javascript
// O agente vai usar execute_script:
Array.from(document.querySelectorAll('a')).map(a => a.href).join('\n')
```

## Teste rapido

Abra `test-basalt.html` no navegador para verificar se o Basalt esta acessivel e funcionando.

## Estrutura

- `manifest.json` - Manifesto da extensao (Manifest V3)
- `sidebar.html` - Interface da sidebar
- `sidebar.js` - Logica principal (chat, tool calls, roteamento)
- `sidebar.css` - Estilos da sidebar
- `ollama.js` - Cliente Ollama (API nativa)
- `basalt.js` - Cliente Basalt (API Anthropic)
- `content.js` - Content script (executa tools na pagina)
- `background.js` - Service worker (roteamento de mensagens)

## Desenvolvimento

Nenhuma build step - vanilla JS puro. Edite os arquivos e recarregue a extensao.

## Notas

- A extensao precisa de permissao para todas as URLs (`<all_urls>`) para funcionar em qualquer site
- O agente pode executar JavaScript arbitrario - use apenas em sitios confiaveis
- O historico de conversa e mantido em memoria (limpo ao fechar a sidebar)