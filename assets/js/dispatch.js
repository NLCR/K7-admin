/**
 * dispatch.js — centrální click dispatcher
 * Jeden listener na document.body místo stovky inline onclick.
 * Všechny klikatelné prvky používají data-a="akce" data-p="pid" atd.
 *
 * Atributy:
 *   data-a="detail"     data-p="uuid:..."     → DocModal.open(pid)
 *   data-a="author"     data-n="Jméno, Rok"   → AuthorModal.open(name)
 *   data-a="copy"       data-t="text"          → UI.copyText(text)
 *   data-a="reindex"    data-p="uuid:..."      → window.Actions.reindexOne(pid)
 *   data-a="delete"     data-p="uuid:..."      → window.Actions.deleteOne(pid)
 *   data-a="col-detail" data-p="uuid:..."      → Collections.openDetail(pid)
 *   data-a="col-edit"   data-p="uuid:..."      → Collections.openEdit(pid)
 *   data-a="col-delete" data-p="uuid:..."      → Collections.deleteCol(pid)
 *   data-a="col-add"    data-p="uuid:..."      → Collections.addItem(colPid, inputVal)
 *   data-a="col-addsel" data-p="uuid:..."      → Collections.addSelectedItems(pid)
 *   data-a="col-remove" data-p="colPid" data-p2="itemPid" → Collections.removeItem
 *   data-a="close"      data-p="modalId"       → UI.closeModal(id)
 */

document.addEventListener('DOMContentLoaded', () => {
  document.body.addEventListener('click', e => {
    // Řazení sloupců v detailu sbírky
    const sortEl = e.target.closest('[data-col-sort]');
    if (sortEl) {
      Collections.sortItems(sortEl.dataset.colPid, sortEl.dataset.colSort);
      return;
    }

    const el = e.target.closest('[data-a]');
    if (!el) return;

    const a  = el.dataset.a;
    const p  = el.dataset.p  || '';
    const p2 = el.dataset.p2 || '';
    const n  = el.dataset.n  || '';
    const t  = el.dataset.t  || '';

    switch (a) {
      case 'detail':     window.DocModal.open(p);                      break;
      case 'author':     window.AuthorModal.open(n);                   break;
      case 'copy':       window.UI.copyText(t || p);                   break;
      case 'reindex':    window.Actions.reindexOne(p);                 break;
      case 'delete':     window.Actions.deleteOne(p);                  break;
      case 'col-detail': window.Collections.openDetail(p);             break;
      case 'col-edit':   window.Collections.openEdit(p);               break;
      case 'col-delete': window.Collections.deleteCol(p);              break;
      case 'col-addsel': window.Collections.addSelectedItems(p);       break;
      case 'col-remove': window.Collections.removeItem(p, p2);         break;
      case 'close':      window.UI.closeModal(p);                      break;
      case 'col-add': {
        const inp = document.getElementById('addToCopidInput');
        window.Collections.addItem(p, inp ? inp.value : '');
        break;
      }
      case 'chk': {
        // checkbox — zpracovává Table.handleCheck přes onclick
        break;
      }
      case 'page':       window.Table.goPage(parseInt(t));              break;
      case 'select-inst':   window.Auth.selectInstance(parseInt(t));          break;
      case 'proc-kill':    window.Processes.kill(t);                           break;
      case 'proc-log':     window.Processes.showLog(t, el.dataset.n || t);     break;
      case 'proc-kill':     window.Processes.kill(t);                          break;
      case 'reindex-modal': window.Actions.reindexOne(window.State.get('modalPid')); break;
      case 'delete-modal': {
        UI.closeModal('detailModalBg');
        window.Actions.deleteOne(window.State.get('modalPid'));
        break;
      }
      default:
        console.warn('[dispatch] Neznámá akce:', a, el);
    }
  });
});
