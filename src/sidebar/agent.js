// Loop de tool calls do agente. Modulo puro: nao toca DOM nem chrome APIs —
// recebe provider, historico e um executor de tools, e reporta via hooks.
import { SYSTEM_PROMPT } from '../core/tools.js';
import { LIMITS } from '../shared/constants.js';

export async function runAgentLoop({
  provider,
  model,
  history,
  executeTool,
  isCancelled,
  hooks = {},
}) {
  const {
    onToolCall = () => {},
    onAssistant = () => {},
    onError = () => {},
    onStatus = () => {},
  } = hooks;

  let iteration = 0;
  // ponytail: guard contra loop — se o modelo repetir as mesmas tool calls, ele travou
  let prevToolSig = '';

  while (true) {
    if (isCancelled()) {
      onError('Interrompido pelo usuario.');
      break;
    }
    if (iteration >= LIMITS.MAX_ITERATIONS) {
      onError('Limite de 50 iteracoes atingido. O modelo pode estar em loop — reformule o pedido.');
      break;
    }
    iteration++;
    onStatus(`Pensando... (iteracao ${iteration})`);

    try {
      const messages = [
        { role: 'system', content: SYSTEM_PROMPT },
        ...history,
      ];

      const msg = await provider.chat(messages, model);
      history.push(msg);

      if (msg.tool_calls && msg.tool_calls.length > 0) {
        // ponytail: mesmo batch de tool calls duas vezes seguidas = modelo em loop
        const sig = JSON.stringify(msg.tool_calls.map(tc => [tc.function.name, tc.function.arguments]));
        if (sig === prevToolSig) {
          onError('O modelo repetiu as mesmas acoes — travou em loop. Tente reformular o pedido sendo mais especifico.');
          break;
        }
        prevToolSig = sig;

        for (const tc of msg.tool_calls) {
          const { name, arguments: args } = tc.function;
          const parsedArgs = typeof args === 'string' ? JSON.parse(args) : (args || {});
          onToolCall(`> ${name}(${JSON.stringify(parsedArgs)})`);

          const result = await executeTool(tc);

          if (result?.screenshot) {
            history.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: 'Screenshot capturado. A pagina foi visualizada.',
            });
          } else {
            // ponytail: trunca resultados grandes — get_page_context em paginas
            // complexas pode ter 50k+ tokens, explodindo o contexto do modelo
            const content = JSON.stringify(result);
            const truncated = content.length > LIMITS.MAX_TOOL_RESULT_CHARS
              ? content.slice(0, LIMITS.MAX_TOOL_RESULT_CHARS) + '... [truncado]'
              : content;
            history.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: truncated,
            });
          }
        }
        // Continua o loop para o modelo processar os resultados
        continue;
      }

      // Sem tool calls — resposta final
      prevToolSig = '';
      onAssistant(msg.content || '');
      break;
    } catch (e) {
      if (e.message?.includes('fetch') || e.message?.includes('Failed')) {
        onError(`Erro de conexao com ${provider.id}. Verifique se o servidor esta rodando.`);
      } else {
        onError(`Erro: ${e.message}`);
      }
      break;
    }
  }
}
