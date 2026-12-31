import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import dados from './dados.json';
import './relatorio.css';

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

function Pagamentos() {
  const [periodo, setPeriodo] = useState('todos');
  const centavos = periodo === 'todos' ? dados.totalCentavos : dados.porPeriodo[periodo];
  const anterior = dados.mesAnterior?.porPeriodo[periodo];
  return (
    <main>
      <h1>{dados.pagina}</h1>
      <label>Período
        <select value={periodo} onChange={(event) => setPeriodo(event.target.value)}>
          <option value="todos">Todos os períodos</option>
          {Object.keys(dados.porPeriodo).map((mes) => <option key={mes}>{mes}</option>)}
        </select>
      </label>
      <h2>{dados.medida}</h2>
      <p className="valor" aria-live="polite">{moeda.format(centavos / 100)}</p>
      {dados.mesAnterior && <>
        <h2>{dados.mesAnterior.medida}</h2>
        <p className="valor" id="valor-anterior" aria-live="polite">{anterior == null ? '—' : moeda.format(anterior / 100)}</p>
      </>}
      <p className="detalhe">Dados sintéticos · recorte preparado para homologação</p>
    </main>
  );
}

createRoot(document.getElementById('root')).render(<Pagamentos />);
