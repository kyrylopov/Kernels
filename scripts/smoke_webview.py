"""Run from developer_version using python -m scripts.smoke_webview."""
import json
import os
import tempfile
import time
from pathlib import Path
from unittest.mock import patch
import webview
from backend.api.bridge import KernelAPI

def check_native_frame(window):
    """Verify that WebView2 actually published a native caption hit region."""
    import ctypes as ct
    from ctypes import wintypes as wt
    from backend.services.windows_frame import user, GWL_STYLE, WS_OVERLAPPEDWINDOW

    hwnd = window.native.Handle.ToInt64()
    style = user.GetWindowLongW(hwnd, GWL_STYLE)
    assert style & WS_OVERLAPPEDWINDOW == WS_OVERLAPPEDWINDOW
    visitor = ct.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
    user.EnumChildWindows.argtypes = [wt.HWND, visitor, wt.LPARAM]
    user.GetWindowRect.argtypes = [wt.HWND, ct.POINTER(wt.RECT)]
    user.SendMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
    bounds = wt.RECT()
    assert user.GetWindowRect(hwnd, ct.byref(bounds))
    x = (bounds.left + bounds.right) // 2
    y = bounds.top + 20
    captions = []

    @visitor
    def hit_test(child, _):
        rect = wt.RECT()
        if user.GetWindowRect(child, ct.byref(rect)) and (
            rect.left <= x < rect.right and rect.top <= y < rect.bottom
        ):
            point = ((y & 0xffff) << 16) | (x & 0xffff)
            if user.SendMessageW(child, 0x0084, 0, point) == 2:  # WM_NCHITTEST -> HTCAPTION
                captions.append(child)
        return True

    user.EnumChildWindows(hwnd, hit_test, 0)
    assert captions, "No native drag region over the title bar"


def check_menu(js):
    result = js("""(()=>{
      const style=document.createElement('style');
      style.textContent=':where(:not([data-test-motion])){transition:none!important;animation:none!important}';
      document.head.append(style);
      const panel=document.querySelector('#chatOptions');
      document.querySelector('#modelTrigger').click();
      const left=panel.getBoundingClientRect().left;
      const lists=Array.from(panel.querySelectorAll('.cs-btn'),b=>{
         b.click();
         const list=document.querySelector('.float-menu[role=listbox]');
         const rect=list.getBoundingClientRect();
         if(document.body.dataset.frost==='on' &&
             getComputedStyle(list).borderTopColor!==getComputedStyle(document.querySelector('.topbar')).borderBottomColor)
           throw Error('Dropdown border differs from panel border');
         const pos=[panel.getBoundingClientRect().left,rect.right];
         b.click();return pos;
      });
      document.querySelector('#modelTrigger').click();
      // Reply style now lives in Settings (tab "Модель"), not in the model popover.
      document.querySelector('.sidebar-nav [data-view="settings"]').click();
      document.querySelector('.settings-tab[data-tab="model"]').click();
      const seg=document.querySelector('.seg[data-for="settingCreativity"]');
      const widths=()=>Array.from(seg.querySelectorAll('.seg button'),b=>{
         const range=document.createRange(); range.selectNodeContents(b);
         return [range.getBoundingClientRect().left,getComputedStyle(b).fontWeight]
      });
      const before=widths();
      const selected=seg.querySelector('.seg-thumb');
      const indicator=()=>{
        const active=seg.querySelector('.seg button.active');
        const rect=selected.getBoundingClientRect(), button=active.getBoundingClientRect();
        return Math.abs(rect.left-button.left)<1 && Math.abs(rect.width-button.width)<1 &&
          rect.width>0 && getComputedStyle(active).backgroundColor==='rgba(0, 0, 0, 0)' &&
          getComputedStyle(selected).backgroundColor==='rgb(124, 108, 245)';
      };
      const initial=indicator();
      const option=seg.querySelector('.seg button:not(.active)');
      const text=getComputedStyle(option).color;
      option.setAttribute('data-demo-hover','');
      const highlight=getComputedStyle(option).color;
      option.removeAttribute('data-demo-hover');
      seg.querySelector('.seg button').click();
      const after=widths();
      const switched=indicator();
      document.querySelector('#newChat').click();
      return {before,after,left,lists,initial,switched,text,highlight}
    })()""")
    print(result,flush=True)
    assert result['before']==result['after'] and len(result['lists'])==2
    assert result['initial'] and result['switched']
    assert result["text"] != result["highlight"]
    for panel,left_list_edge in result['lists']:
        assert panel==result['left'] and left_list_edge<=panel

def check_sidebar(js, wait):
    for collapsed in (False, True):
        boxes = js("""(()=>{
          const sidebar=document.querySelector('#sidebar').getBoundingClientRect();
          return Array.from(document.querySelectorAll('.sidebar-nav button'), button=>{
            const r=button.getBoundingClientRect();
            return [r.width,r.height,r.left+r.width/2-sidebar.width/2-sidebar.left,r.top,r.bottom];
          }).filter(box=>box[0]>0);
        })()""")
        assert len(boxes) == (1 if collapsed else 3)
        size = 42
        assert all(box[:2] == [size, size] for box in boxes)
        assert abs(boxes[len(boxes)//2][2]) <= 1 and boxes[-1][-1] <= js("innerHeight")
        if not collapsed:
            assert boxes[0][-2] == boxes[1][-2] == boxes[2][-2]
            assert boxes[0][2] < 0 < boxes[2][2] and abs(boxes[0][2]+boxes[2][2]) <= 1
        js("""[...document.querySelectorAll('.sidebar-nav button')].find(b=>b.offsetWidth).dispatchEvent(
               new PointerEvent('pointerover',{bubbles:true}))""")
        label = "Меню" if collapsed else "Модели"
        wait(f"document.querySelector('.tooltip.show')?.textContent === '{label}'")
        if collapsed:
            assert js("""(()=>{
              const more=document.querySelector('.nav-more');
              more.click();
              const menu=document.querySelector('.float-menu[role=menu]');
              const r=menu.getBoundingClientRect();
              const items=menu.querySelectorAll('[role=menuitem]');
              if (r.left < more.getBoundingClientRect().right || r.bottom > innerHeight ||
                  items.length!==3 || document.activeElement!==items[0]) return false;
              items[0].dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}));
              if(document.activeElement!==items[1]) return false;
              items[1].dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
              return !menu.isConnected && document.activeElement===more;
            })()""")
        js("document.getElementById('sidebarToggle').click()")


def check_installation(js, wait):
    js("document.getElementById('devInstallStart').click()")
    wait("document.getElementById('taskSlot').dataset.state === 'run'")
    result = js("""(()=>{
      const get = selector=>document.querySelector(selector);
      const frost = selector=>{
        const track=get(selector), layer=getComputedStyle(track,'::before');
        const card=getComputedStyle(track.closest('.task-card,.model-card,.set-group'),'::before');
        const blur=style=>parseFloat(style.backdropFilter.slice(5)) || 0;
        return blur(layer)>blur(card) && layer.backgroundImage==='none' && layer.boxShadow==='none'
          && layer.backgroundColor==='rgba(0, 0, 0, 0)' && getComputedStyle(track).backgroundColor==='rgba(0, 0, 0, 0)';
      };
      const views = Array.from(document.querySelectorAll('.sidebar-nav [data-view]'), item=>{
        item.click();
        if(item.getAttribute('aria-current') !== 'page') throw Error('Missing current page');
        return get('.view.active').id;
      });
      return {
        views,
        label:get('#view-models h1 + .eyebrow').textContent,
        glass:[frost('.task-bar'),frost('.model-card .progress'),
          frost('.switch input:not(:checked) + span'),frost('.switch input:checked + span')],
        fill:getComputedStyle(get('#taskFill')).backgroundImage,
      };
    })()""")
    print(result, flush=True)
    assert result['views'] == ['view-models', 'view-history', 'view-settings']
    assert result['label'] == 'OLLAMA LIBRARY'
    glass = os.environ.get('TEST_FROST','on') == 'on'
    assert result['glass'] == [glass, glass, glass, False]
    assert 'rgb(129, 114, 255)' in result['fill'] and 'rgb(113, 160, 255)' in result['fill']
    js("document.getElementById('taskCancel').click()")
    assert js("document.getElementById('taskSlot').dataset.state") == 'cancelled'
    js("""(()=>{
      const emit=(type,detail)=>window.dispatchEvent(new CustomEvent(type,{detail}));
      emit('setup_status',{text:'Test'});
      const slot=document.getElementById('taskSlot');
      const read=slot.getBoundingClientRect.bind(slot);
      window.progressReads=0;
      slot.getBoundingClientRect=()=>{window.progressReads++;return read()};
      for(let n=1;n<=150;n++) emit('setup_progress',{progress:n/200});
    })()""")
    wait("document.getElementById('taskMeta').textContent==='75%'")
    assert js("window.progressReads") == 0
    js("""delete document.getElementById('taskSlot').getBoundingClientRect;
          window.dispatchEvent(new CustomEvent('setup_done',{detail:{ok:false,error:'test failure'}}));
          document.getElementById('taskDetailsToggle').click()""")
    assert js("document.querySelector('.task-card.expanded .task-details-body').textContent.includes('test failure')")


def check_status_caption(js):
    assert js("""(()=>{
        const toggle=document.querySelector('#settingConnText');
        const row=document.querySelector('#connectionPosRow');
        const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
        if(!row.hidden || !toggle.checked) return false;
        toggle.click();
        if(reduced) {
            if(row.hidden) return false;
            toggle.click();
            return row.hidden;
        }
        // Sample both directions deterministically, even if the hidden WebView throttles frames.
        const height=()=>row.getBoundingClientRect().height;
        const full=row.firstElementChild.getBoundingClientRect().height;
        const sample=(animation,point)=>{
            animation.pause();
            animation.currentTime=animation.effect.getTiming().duration * point;
            return height();
        };
        const reveal=row.getAnimations()[0];
        if(!reveal || sample(reveal,0)!==0) return false;
        const partial=sample(reveal,0.2);
        if(partial<=0 || partial>=full) return false;
        toggle.click();
        const collapse=row.getAnimations()[0];
        const smooth=!!collapse && Math.abs(sample(collapse,0)-partial)<1
            && sample(collapse,0.9)<1 && row.firstElementChild.getBoundingClientRect().height===full;
        collapse?.play();
        return smooth;
    })()"""), "Indicator position must open and reverse smoothly"


def check_hover_previews(js, wait):
    for page, parts in {
        "sidebar": ("newChat", "chats", "bottom"),
        "chat": ("send", "model", "actions"),
        "settings": ("tabs", "buttons"),
        "menus": ("menus",),
    }.items():
        js(f"document.querySelector('[data-route={page}]').click()")
        for part in parts:
            if part == "actions":
                js("document.querySelectorAll('.chat-stage-tabs button')[1].click()")
            wait("!!document.querySelector('.studio-preview')?.shadowRoot?.querySelector('link')?.sheet")
            js(f"document.querySelector('.studio-item[data-part={part}]').click()")
            results = js("""(()=>{
                const shadow=document.querySelector('.studio-preview').shadowRoot;
                const read=node=>{
                    const css=getComputedStyle(node);
                    return [css.backgroundColor,css.color,css.filter].join('|');
                };
                const buttons=[...shadow.querySelectorAll('button')];
                return [...document.querySelectorAll('.studio-actions [aria-pressed]')].map(toggle=>{
                    const before=new Map(buttons.map(b=>[b,read(b)]));
                    toggle.click();
                    const targets=buttons.filter(b=>b.hasAttribute('data-demo-hover'));
                    const ok=targets.length && targets.every(b=>before.get(b)!==read(b));
                    toggle.click();
                    return !!ok && !shadow.querySelector('[data-demo-hover]') &&
                        [...toggle.parentElement.children].every(b=>b.offsetHeight>0 && b.offsetHeight<=30);
                });
            })()""")
            assert results == [True] * (2 if part == "send" else 1), (page, part, results)
        js("document.querySelector('.ap-back').click()")


def check_wallpaper(js, wait):
    assert js("""(()=>{
      const clear=button=>{
        const s=getComputedStyle(button);
        return s.backgroundColor==='rgba(0, 0, 0, 0)' && s.backgroundImage==='none'
          && s.backdropFilter==='none' && s.boxShadow==='none';
      };
      const buttons=document.querySelectorAll('.ap-profiles-link,.sb-toggle,.sidebar-chat:not(.active),.window-control,.settings-tab:not(.active),.composer .tool-button');
      if(![...buttons].every(clear) || getComputedStyle(document.querySelector('.sb-toggle')).borderTopColor!=='rgba(0, 0, 0, 0)') return false;
      const trigger=document.querySelector('#settingKeep').closest('.cselect').querySelector('.cs-btn');
      trigger.click();
      const others=document.querySelectorAll('.float-menu[role=listbox] .float-item:not(.selected)');
      const ok=others.length>0 && [...others].every(clear);
      trigger.click();
      return ok;
    })()""")
    js("document.querySelector('[data-route=wallpaper]').click()")
    wait("""document.querySelector('.ap-wall-sample .appearance-photo')?.style.backgroundImage.includes('data:image')""")
    for area in ("main","window","main"):
        js(f"document.querySelector('.ap-area[data-area={area}]').click()")
        assert js("""(()=>{
          const rect=sel=>document.querySelector(sel).getBoundingClientRect();
          const main=document.body.dataset.wallpaperArea==='main';
          const wall=rect('.main > .ap-wallpaper, body > .ap-wallpaper');
          const mini=rect('.ap-wall-sample > .ap-wallpaper');
          const frame=rect('.ap-wall-frame');
          const near=(a,b)=>Math.abs(a-b)<1;
          return near(wall.top,main?rect('.topbar').bottom:0)
            && near(wall.left,main?rect('.sidebar').right:0)
            && near(wall.bottom,innerHeight) && near(wall.right,innerWidth)
            && near(mini.top,main?rect('.ap-wall-header').bottom:frame.top)
            && near(mini.left,main?rect('.ap-wall-side').right:frame.left)
            && near(mini.right,frame.right) && near(mini.bottom,frame.bottom);
        })()"""), area
        assert js("document.body.dataset.wallpaperArea") == area
    if os.environ.get("TEST_FROST","on") == "on":
        assert js("""['.ap-image-position','.ap-position-map'].every(sel=>
          getComputedStyle(document.querySelector(sel)).borderTopColor===
          getComputedStyle(document.querySelector('.topbar')).borderBottomColor)""")
    js("document.querySelector('.ap-back').click()")


def check_glass(js):
    js("document.querySelector('.ap-back').click();document.querySelector('[data-route=glass]').click()")
    for first in (0,1,50,99,100):
        js("""(()=>{
          const set=(key,n)=>{
            const slider=document.querySelector('[data-key='+key+'] input[type=range]');
            slider.value=n;slider.dispatchEvent(new Event('input'));slider.dispatchEvent(new Event('change'));
          };
          const first=FIRST;
          set('buttonAlpha',first);set('fieldAlpha',100-first);
          set('hoverAlpha',first);
          set('buttonBorderAlpha',first);set('panelBorderAlpha',100-first);
        })()""".replace("FIRST",str(first)))
        time.sleep(.25)
        result=js("""(()=>{
          const css=sel=>getComputedStyle(document.querySelector(sel));
          const alpha=c=>{
            const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
            ctx.fillStyle=c;ctx.fillRect(0,0,1,1);return ctx.getImageData(0,0,1,1).data[3]
          }
          const fill=sel=>alpha(css(sel).backgroundColor);
          const edge=sel=>alpha(css(sel).borderTopColor);
          const hoverGain=sel=>{
            const button=document.querySelector(sel);
            const base=fill(sel);
            button.setAttribute('data-demo-hover','');
            const change=fill(sel)-base;
            button.removeAttribute('data-demo-hover');
            return change;
          };
          const tab=document.querySelector('.settings-tab.active');
          const resting=fill('.settings-tab.active');
          tab.setAttribute('data-demo-hover','');
          const hovered=fill('.settings-tab.active');
          tab.removeAttribute('data-demo-hover');
          return {
            resting,hovered,send:fill('.send-button'),field:fill('.composer'),
            search:fill('.search-input'),preview:fill('.ap-glass-demo .mini-input'),
            fieldEdges:[edge('.composer'),edge('.ap-glass-demo .mini-input')],
            plain:['.settings-tab:not(.active)', '.sb-toggle', '.window-control', '.ap-back',
              '#attachButton', '#micButton', '#modelTrigger', '.mini-chat .msg-icon'].map(sel=>{
                const style=css(sel);
                return fill(sel)===0 && style.backgroundImage==='none' && style.backdropFilter==='none'
                  && style.boxShadow==='none';
              }),
            hoverGains:['.settings-tab:not(.active)', '.sb-toggle', '#attachButton',
              '#messages .assistant .msg-icon:last-child',
              '.mini-chat .assistant .msg-icon:last-child'].map(hoverGain),
            controls:[edge('.set-button'),edge('.sidebar-nav .nav-item'),edge('#devResponseTemplate'),edge('#devInstallTitle'),
              edge('#devInstallDuration'),edge('.metric-card'),alpha(css('.num-steps').borderLeftColor)],
            panels:[alpha(css('.sidebar').borderRightColor),alpha(css('.topbar').borderBottomColor),
              edge('.model-card'),edge('.custom-model'),edge('.history-item'),edge('.task-card'),
              edge('.task-details-body'),edge('#chatOptions'),edge('.toast'),edge('.tooltip'),
              edge('.settings-panel .set-group'),edge('.ap-group'),edge('.set-row + .set-row'),
              edge('.message.user .message-content'),
              edge('.message.assistant .message-content'),edge('.mini-chat .assistant .message-content')],
            borderless:css('.ap-toolbar').borderTopWidth==='0px',
            redoInactive:css('.ap-toolbar button:nth-of-type(2)').pointerEvents==='none'
              && hoverGain('.ap-toolbar button:nth-of-type(2)')===0,
            noSeams:css('.cs-btn').boxShadow==='none' && css('.nav-item').backgroundOrigin==='border-box'
              && css('.nav-item').backgroundRepeat==='no-repeat',
            blur:parseFloat(css('.settings-tab.active').backdropFilter.slice(5))||0,
            gradient:css('.send-button').backgroundImage!=='none'
          };
        })()""")
        print(result,flush=True)
        assert all(result["plain"]), result["plain"]
        assert result["noSeams"] and result["borderless"] and result["redoInactive"]
        assert result["fieldEdges"] == [0,0]
        assert result["field"] == result["search"] == result["preview"]
        assert result["gradient"] == bool(first)
        assert all(abs(n - 255*first/100) <= 1 for n in result["controls"])
        if first in (0,50,100):
            assert all((n > 0) == bool(first) for n in result["hoverGains"])
        assert all(abs(n - 255*(100-first)/100) <= 1 for n in result["panels"])
        assert abs(result["blur"] - 12*first/100) < .01
        for key in ("resting", "send", "field"):
            strength = 100-first if key=="field" else first
            assert 0 < result[key] < 255 if strength else result[key] == 0
        if first > 1:
            assert result["resting"] < result["hovered"] < 255
        elif first == 0:
            assert result["hovered"] == 0
        else:
            # At 1% both alpha values can round to the same 8-bit channel.
            assert result["resting"] <= result["hovered"]
            assert max(result["resting"],result["send"],result["hovered"]) <= 3
        if first == 99:
            assert result["field"] <= 2


def check_native_close(window, api, wait):
    """Exercise the system close command, including a cancelled draft prompt."""
    from ctypes import wintypes as wt
    from backend.services.windows_frame import user

    hwnd = window.native.Handle.ToInt64()
    user.PostMessageW.argtypes = [wt.HWND, wt.UINT, wt.WPARAM, wt.LPARAM]
    window.events.closing += api.on_window_closing

    def request_close():
        assert user.PostMessageW(hwnd, 0x0112, 0xF060, 0)  # WM_SYSCOMMAND, SC_CLOSE

    js = window.evaluate_js
    js("""(()=>{
        if (!document.querySelector('[data-key=frostBlur]')) {
            document.querySelector('.ap-back').click();
            document.querySelector('[data-route=glass]').click();
            document.querySelector('[data-key=frost] input').click();
        }
        const slider=document.querySelector('[data-key=frostBlur] input');
        slider.value=68;
        slider.stepUp();
        slider.dispatchEvent(new Event('input'));
        slider.dispatchEvent(new Event('change'));
    })()""")
    assert js("document.querySelector('[data-key=frostBlur] output').value") == "69%"
    assert js("getComputedStyle(document.body).getPropertyValue('--frost-blur').trim()") == "22.08px"
    js("document.querySelector('.sidebar-chat').click()")
    wait("document.querySelectorAll('.modal-actions button').length===3")
    js("document.querySelector('.modal-actions button').click()")
    assert js("document.querySelector('.view.active').id") == "view-settings"
    request_close()
    wait("document.querySelectorAll('.modal-actions button').length===3")
    js("document.querySelector('.modal-actions button').click()")
    for _ in range(50):
        if not api._close_confirmation_pending:
            break
        time.sleep(.02)
    assert not api._close_confirmation_pending
    js("document.querySelector('.ap-toolbar button:last-child').click()")
    wait("document.querySelectorAll('.ap-toolbar button:disabled').length===3")
    js("document.getElementById('promptInput').value='draft'")
    request_close()
    request_close()
    wait("document.querySelectorAll('.modal').length === 1")
    js("document.querySelector('.modal-actions .set-button').click()")
    for _ in range(50):
        if not api._close_confirmation_pending:
            break
        time.sleep(.02)
    assert not api._close_confirmation_pending
    assert js("document.getElementById('promptInput').value") == 'draft'
    if os.environ.get("TEST_FROST","on") == "on":
        request_close()
        wait("!!document.querySelector('.modal-actions .primary')")
        js("document.querySelector('.modal-actions .primary').click()")
    else:
        js("document.getElementById('promptInput').value=''")
        request_close()
    assert window.events.closed.wait(5), "System close did not finish"


def fixture_response(path, data, **kwargs):
    """Fixed local transport for the smoke project only. Never invokes a real model."""
    import io
    import json
    assert path == "/api/chat"
    body = json.loads(data)
    if "tools" not in body:
        message = {"content": "ping — chat result"}
    else:
        turns = sum(item["role"] == "tool" for item in body["messages"])
        calls = [
            ("read_file", {"path":"sample.txt"}),
            ("edit_file", {"path":"sample.txt", "old_text":"only in project", "new_text":"approved edit"}),
        ]
        if turns < len(calls):
            name, args = calls[turns]
            message = {"content":"", "tool_calls":[{"function":{"name": name, "arguments":args}}]}
        else:
            message = {"content": "Project fixture complete."}
    return io.BytesIO(json.dumps({"done": True, "message":message, "eval_count":5, "prompt_eval_count":190}).encode() + b"\n")


def check_code(js, wait, api, project):
    """Use a real WebView and Python bridge, with a temporary local project."""
    assert api._code_origin_trusted

    def switch(target):
        js("document.getElementById('modeSwitch').click()")
        wait("document.querySelectorAll('.mode-switch-item').length===2")
        assert js("""(() => {
          const icon = selector => document.querySelector(selector+' .mode-switch-icon use').getAttribute('href');
          return icon('#modeSwitch') === icon('.mode-switch-item.selected') &&
                 icon('#openChat') !== icon('#openCode');
        })()""")
        js(f"document.getElementById('{target}').click()")
        wait("!document.querySelector('.mode-switch-item')")

    def layout():
        return js("""(()=>{
          const box = selector => {
            const {left,top,width,height}=document.querySelector(selector).getBoundingClientRect();
            return [left,top,width,height];
          };
          return {
            sidebar:box('#sidebar'), toggle:box('#sidebarToggle'),
            action:box(document.body.classList.contains('code-active')?'#codeOpenProject':'#newChat'),
            monitor:box('#monitorSection'), bottom:box('.sidebar-bottom'), nav:box('.sidebar-nav'),
            header:box('.topbar'), mode:box('#modeSwitch'), title:box('#pageTitle').slice(0,2),
          };
        })()""")

    def check_layout(expected):
        actual = layout()
        assert actual == expected, {key: (expected[key], actual[key]) for key in expected
                                    if expected[key] != actual[key]}

    def check_panel():
        wait("""(() => {
          const box = s => document.querySelector(s)?.getBoundingClientRect();
          const panel=box('.kc-panel'), bar=box('.topbar'), tools=box('.kc-tools'), body=box('.kc-body');
          return !!panel?.width && panel.top===bar.bottom && panel.bottom===body.bottom &&
            Math.abs(panel.right-bar.right)<1 && Math.abs(body.right-panel.left)<1 &&
            tools.top>=bar.bottom && tools.right<=panel.left && panel.left-tools.right<30;
        })()""")

    def toggle_panel(opening):
        # A hidden WebView can suspend animation frames. Seek the actual CSS
        # transition to sample the moving edge, then let React finish closing.
        js("""(() => {
          const dock=document.querySelector('.kc-dock');
          dock.setAttribute('data-test-motion', '');
          dock.getBoundingClientRect();
          document.querySelector('#codeToggleRight').click();
        })()""")
        frames = js("""(() => {
          const dock=document.querySelector('.kc-dock');
          const transition=dock.getAnimations().find(a=>a.transitionProperty==='--kc-reveal');
          if (!transition) return [];
          transition.pause();
          const box=s=>document.querySelector(s).getBoundingClientRect();
          const frames=[0,.08,.23,.36,.5,.85,.98].map(point=>{
            transition.currentTime=transition.effect.getTiming().duration * point;
            const edge=dock.getBoundingClientRect();
            return [edge.width, edge.left-box('.kc-tools').right, edge.top-box('.topbar').bottom];
          });
          transition.finish();
          return frames;
        })()""")
        if not js("matchMedia('(prefers-reduced-motion: reduce)').matches"):
            assert frames and all(abs(gap-16)<1 and abs(top)<1 for _,gap,top in frames), frames
            widths = [frame[0] for frame in frames]
            assert len(set(widths)) > 2 and widths == sorted(widths, reverse=not opening), frames
        js("document.querySelector('.kc-dock').removeAttribute('data-test-motion')")
        wait("!!document.querySelector('#codeFileTree')" if opening else "!document.querySelector('.kc-panel')")

    def check_context():
        if api.developer_settings["mock_mode"]:
            assert js("document.querySelector('#codeContextRing').getAttribute('stroke-dashoffset')==='100'")
        else:
            wait("""document.querySelector('#codeContextRing')?.getAttribute('stroke-dashoffset') < 100 &&
                    document.querySelector('#codeContextMeter')?.dataset.tipSub.includes('195')""")

    def summary(tab):
        js("document.getElementById('codeSummary').click()")
        wait("document.querySelector('#codeSummary').getAttribute('aria-expanded')==='true'")
        assert js("""Array.from(document.querySelectorAll('.float-menu[role=menu] [data-code-tab]'),
                    b=>b.dataset.codeTab)""") == ["files", "changes"]
        js(f"document.querySelector('[data-code-tab={tab}]').click()")
        wait("!document.querySelector('[data-code-tab]') && !!document.querySelector('.kc-panel')")

    js("document.getElementById('promptInput').value='chat draft'")
    initial = layout()
    js("""document.getElementById('sidebarResizer').dispatchEvent(
           new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))""")
    expanded = layout()
    assert expanded["sidebar"][2] > initial["sidebar"][2]
    assert expanded["title"][0] >= expanded["mode"][0] + expanded["mode"][2]
    assert (expanded["monitor"][3] > 0) == api.settings["monitoring"]
    assert js("document.querySelector('#pageTitle').textContent==='Чат'")
    switch("openCode")
    wait("!!document.querySelector('#codeOpenProject:enabled') && !!document.querySelector('#codeEmptyOpen')")
    check_layout(expanded)
    assert js("document.getElementById('codeNewTask').disabled && !document.querySelector('.kc-warning')")
    assert js("""(() => {
      const label=document.querySelector('#codeOpenProject .label');
      const range=document.createRange(); range.selectNodeContents(label);
      return range.getBoundingClientRect().right<=label.getBoundingClientRect().right+1 &&
        label.scrollWidth<=label.clientWidth+1;
    })()""")
    assert js("""(()=>{
      const get=s=>document.querySelector(s), rect=s=>get(s).getBoundingClientRect();
      const cards=[...document.querySelectorAll('#codeEmpty [data-code-prompt]')];
      const tools=[...document.querySelectorAll('.kc-tools > button')];
      return document.querySelectorAll('.sidebar').length===1 &&
        !get('.kc-sidebar,.kc-head,.kc-panel') && !get('#newChat').offsetWidth &&
        !!get('#codeOpenProject').offsetWidth && !get('#sidebarChatList').offsetWidth &&
        get('#modeSwitchLabel').textContent==='Kernel Code' &&
        get('#pageTitle').textContent==='Проект не выбран' &&
        tools.map(b=>b.id).join(',')==='codeSummary,codeToggleTerminal,codeToggleRight' &&
        tools.every(b=>b.matches('.sb-toggle[aria-label]') && b.querySelector('svg') &&
          !b.textContent.trim() && b.offsetWidth && b.offsetHeight) &&
        !!get('.topbar .top-actions #codeContextMeter') && !get('.kc-tools #codeContextMeter') &&
        rect('#codeContextMeter').top>=rect('.topbar').top &&
        rect('#codeContextMeter').bottom<=rect('.topbar').bottom &&
        rect('#codeContextMeter').right<=rect('.window-controls').left &&
        rect('.kc-tools').top>=rect('.topbar').bottom &&
        rect('.kc-tools').left>rect('.topbar').left+rect('.topbar').width/2 &&
        get('#codeToggleRight use').getAttribute('href')===get('#sidebarToggle use').getAttribute('href') &&
        !!get('#codeEmpty.welcome .kc-hero svg') && !!get('.composer #codeInput:enabled') &&
        !!get('.composer #codeMicButton.mic-button') && !!get('.composer #codeSend.send-button') &&
        cards.length===5 && cards.every(b=>b.offsetWidth && b.querySelector('small') && b.querySelector('b')) &&
        cards[0].offsetTop===cards[2].offsetTop && cards[3].offsetTop===cards[4].offsetTop &&
        rect('#codeEmptyOpen').top>cards[4].getBoundingClientRect().bottom &&
        rect('#codeEmptyOpen').bottom<rect('.kc-composer').top;
    })()""")
    js("document.getElementById('codeContextMeter').click()")
    wait("document.querySelector('.tooltip.show .tip-title')?.textContent.includes('Контекст')")
    js("document.getElementById('sidebarToggle').click()")
    wait("!!document.querySelector('#sidebar.collapsed #codeProjectsButton')?.offsetWidth")
    collapsed = layout()
    assert 0 < collapsed["sidebar"][2] < expanded["sidebar"][2]
    switch("openChat")
    wait("!!document.querySelector('#sidebar.collapsed #chatsButton')?.offsetWidth")
    check_layout(collapsed)
    switch("openCode")
    wait("!!document.querySelector('#codeOpenProject:enabled')")
    check_layout(collapsed)
    js("document.getElementById('sidebarToggle').click()")
    wait("!!document.querySelector('#sidebar:not(.collapsed) #codeProjectList')?.offsetWidth")
    check_layout(expanded)
    print("Shared chat and Code layout verified at custom width and collapsed in both directions", flush=True)

    def type_prompt(value):
        js(f"""(()=>{{
          const el=document.getElementById('codeInput');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, {json.dumps(value)});
          el.dispatchEvent(new Event('input', {{bubbles:true}}));
        }})()""")

    def drop_file(selector):
        js(f"""(()=>{{
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(new File(['demo'], 'note.txt', {{type:'text/plain'}}));
          document.querySelector('{selector}').dispatchEvent(new DragEvent('drop',
            {{dataTransfer,bubbles:true,cancelable:true}}));
        }})()""")

    def check_attachment(selector):
        drop_file(selector)
        wait("document.querySelector('#codeAttachments .attachment-name')?.textContent==='note.txt'")
        assert js("document.querySelectorAll('#codeAttachments .attachment-chip').length") == 1
        js("document.querySelector('#codeAttachments .attachment-remove').click()")
        wait("!document.querySelector('#codeAttachments .attachment-chip')")

    check_attachment('#codeEmpty')
    type_prompt("draft before selection")
    pick = "document.getElementById('codeOpenProject').click()"
    if os.environ.get("TEST_NATIVE_PICKER") == "1":
        print("Select the temporary project in the system dialog:", project, flush=True)
        js(pick)
        wait("!!document.querySelector('#codeNewTask:enabled')")
    else:
        # Substitute only the OS selection, never the project or the bridge response.
        with patch.object(api._window, "create_file_dialog", return_value=(str(project),)) as dialog:
            js(pick)
            wait("!!document.querySelector('#codeNewTask:enabled')")
            dialog.assert_called_once()
    assert Path(js("document.querySelector('.kc-projects [data-current=true] .kc-item').title")) == project
    assert js("document.getElementById('pageTitle').textContent") == project.name
    check_layout(expanded)
    assert js("!document.querySelector('.kc-tasks .kc-item')")
    assert js("document.querySelector('#codeInput').value==='draft before selection'")
    js("document.getElementById('codeNewTask').click()")
    wait("!!document.querySelector('.kc-tasks [data-current=true] .kc-item:enabled')")
    assert js("document.querySelector('#codeInput').value==='draft before selection'")
    type_prompt("")
    state = api.code_bootstrap()
    assert state["ok"] and len(state["projects"]) == len(state["tasks"]) == 1, state
    pid, tid = state["active_project_id"], state["active_task_id"]
    assert pid == state["projects"][0]["id"] and tid == state["tasks"][0]["id"]
    assert api._code_store.task_path(pid, tid).is_file()
    js("document.querySelector('.kc-tasks .kc-side-action').click()")
    wait("document.querySelectorAll('.float-menu[role=menu] [role=menuitem]').length===2")
    js("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
    wait("!document.querySelector('.float-menu[role=menu]')")
    print("Empty Code -> open folder -> create and persist task verified", flush=True)
    wait("!!document.querySelector('#codeFileTree .kc-tree-row')")
    check_panel()
    initial_panel = js("document.querySelector('.kc-panel').offsetWidth")
    js("""document.querySelector('.kc-x').dispatchEvent(
            new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))""")
    wait(f"document.querySelector('.kc-panel').offsetWidth==={initial_panel - 16}")
    check_panel()
    assert js("document.querySelector('#codeFileTree').innerText.trim().includes('sample.txt')")
    assert not js("document.querySelector('#codeFileTree').innerText.includes('.env')")
    toggle_panel(False)
    toggle_panel(True)
    js("document.getElementById('codeToggleRight').click()")
    wait("!document.querySelector('.kc-panel')")
    summary("changes")
    wait("document.querySelector('.kc-panel strong')?.textContent==='Изменения'")
    summary("files")
    wait("!!document.querySelector('#codeFileTree .kc-tree-row')")
    check_panel()
    check_layout(expanded)
    assert js("document.querySelector('#codeInput').getBoundingClientRect().width > 100")
    assert js("document.querySelector('#codeWorkspace').scrollWidth <= document.querySelector('#codeWorkspace').clientWidth")
    js("document.querySelector('#codeFileTree .kc-tree-row').click()")
    wait("document.querySelector('.kc-file')?.textContent === 'only in project'")
    js("document.querySelectorAll('[data-code-prompt]')[4].click()")
    wait("document.querySelector('#codeInput').value.length > 0 && !document.querySelector('#codeSend').disabled")
    js("document.getElementById('codeSend').click()")
    if api.developer_settings["mock_mode"]:
        wait("document.querySelector('.kc-answer')?.textContent.includes('Тестовый режим Kernel Code')")
    else:
        sample = project / "sample.txt"
        wait("!!document.querySelector('#codeApprove')")
        assert js("document.querySelector('.kc-request').innerText.includes('approved edit')")
        assert sample.read_text() == "only in project"
        js("document.querySelector('#codeApprove').click()")
        wait("document.querySelector('.kc-answer')?.textContent.includes('Project fixture complete')")
        assert sample.read_text() == "approved edit"
        summary("changes")
        wait("!!document.querySelector('#codeChangeList button')")
        js("document.querySelector('#codeChangeList button').click()")
        wait("document.querySelector('.kc-panel .kc-diff')?.innerText.includes('approved edit')")
        js("document.querySelector('#codeRevert').click()")
        wait("!!document.querySelector('#codeDeny')")
        assert sample.read_text() == "approved edit"
        js("document.querySelector('#codeApprove').click()")
        wait("document.querySelector('#codeRevert')?.textContent.includes('отменено')")
        assert sample.read_text() == "only in project"
        print("Read -> approved edit -> diff -> approved rollback verified", flush=True)
    wait("!!document.querySelector('#codeSend') && !!document.querySelector('.kc-status')")
    check_context()
    assert js("!!document.querySelector('#codeMessages .message.assistant.kc-answer .message-content')")
    js("document.querySelector('#codeToggleTerminal').click()")
    wait("!!document.querySelector('#codeTerminalCommand')")
    check_panel()
    check_attachment('.kc-answer')
    check_attachment('#codeInput')
    drop_file('.kc-panel')
    drop_file('.kc-terminal')
    type_prompt("long draft\n" * 12)
    wait("""document.querySelector('#codeInput').value.length > 100 &&
            document.querySelector('#codeMessages').clientHeight >= 64 &&
            document.querySelector('#codeTerminalRun').getBoundingClientRect().bottom <= innerHeight""")
    assert js("!document.querySelector('#codeAttachments .attachment-chip')")
    type_prompt("")
    if os.environ.get("TEST_FROST","on") == "on":
        assert js("""['.kc-panel','.kc-terminal'].every(s=>{
          const css=getComputedStyle(document.querySelector(s));
          const sidebar=getComputedStyle(document.querySelector('#sidebar'));
          return css.backdropFilter!=='none' && css.backdropFilter===sidebar.backdropFilter &&
                 css.backgroundColor===sidebar.backgroundColor;
        })""")
    if api.developer_settings["force_offline"]:
        assert js("document.querySelector('#codeTerminalCommand').disabled")
    else:
        js("""(()=>{const input=document.getElementById('codeTerminalCommand');
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'Write-Output 48271');
            input.dispatchEvent(new Event('input',{bubbles:true}))})()""")
        wait("!document.getElementById('codeTerminalRun').disabled")
        js("document.getElementById('codeTerminalRun').click()")
        wait("!!document.querySelector('#codeDeny')")
        assert js("document.activeElement.id === 'codeDeny' && !document.getElementById('codeTerminalLog').textContent")
        js("document.getElementById('codeDeny').click()")
        wait("!document.getElementById('codeTerminalRun').disabled")
        assert not js("document.getElementById('codeTerminalLog').textContent")
        js("document.getElementById('codeTerminalRun').click()")
        wait("!!document.querySelector('#codeApprove')")
        js("document.getElementById('codeApprove').click()")
        wait("!!document.querySelector('#codeTerminalLog .kc-pos')")
        assert js("document.getElementById('codeTerminalLog').innerText.split('48271').length>=3")
    answer = js("document.querySelector('.kc-answer').textContent")
    switch("openChat")
    wait("!document.body.classList.contains('code-active') && !document.getElementById('codeWorkspace')")
    check_layout(expanded)
    assert js("document.getElementById('pageTitle').textContent==='Чат'")
    assert js("document.getElementById('promptInput').value==='chat draft'")
    assert js("document.querySelector('#messages').textContent.includes('ping')")
    assert not js("document.querySelector('#messages').textContent.includes('Kernel Code')")
    js("document.getElementById('promptInput').value=''")
    switch("openCode")
    wait("!!document.querySelector('.kc-answer')")
    assert js("document.querySelector('.kc-answer').textContent") == answer
    # A click on the current task is a no-op. Switch away to force a real code_select_task.
    js("document.getElementById('codeNewTask').click()")
    wait("document.querySelectorAll('.kc-tasks .kc-item:enabled').length === 2 && !document.querySelector('.kc-answer')")
    assert api.code_bootstrap()["active_task_id"] != tid
    js("document.getElementById('sidebarToggle').click()")
    wait("!!document.querySelector('#sidebar.collapsed #codeProjectsButton')?.offsetWidth")
    js("document.getElementById('codeProjectsButton').click()")
    wait("!!document.querySelector('.chats-popup .kc-tasks [data-current=false] .kc-item')?.offsetWidth")
    js("document.querySelector('.chats-popup .kc-tasks [data-current=false] .kc-item').click()")
    wait("!!document.querySelector('.kc-answer') && !!document.querySelector('#codeNewTask:enabled')")
    assert js("!document.querySelector('.chats-popup')")
    check_layout(collapsed)
    js("document.getElementById('sidebarToggle').click()")
    wait("!!document.querySelector('#sidebar:not(.collapsed) #codeProjectList')?.offsetWidth")
    assert js("document.querySelector('.kc-answer').textContent") == answer
    assert api.code_bootstrap()["active_task_id"] == tid
    check_context()
    assert not js("!!document.querySelector('.kc-warning')")
    print("Chat draft preserved -> Code -> original task and history reloaded from storage", flush=True)
    type_prompt("draft before settings")
    for view in ("models", "history", "settings"):
        js(f"document.querySelector('.sidebar-nav [data-view={view}]').click()")
        wait(f"!!document.querySelector('#view-{view}.active')?.offsetWidth")
        assert js("""document.body.classList.contains('code-active') &&
          document.querySelector('#codeRoot').hidden && !document.querySelector('#view-chat').offsetWidth &&
          document.querySelector('#modeSwitchLabel').textContent==='Kernel Code' &&
          !!document.querySelector('#codeTaskList [data-current=true]')?.offsetWidth &&
          !document.querySelector('#codeTaskList .kc-item.active')""")
        assert api.settings["last_workspace"] == "kernel_code"
    assert js("document.querySelector('#settingMonitoring').checked") == api.settings["monitoring"]
    js("document.querySelector('#codeTaskList [data-current=true] .kc-item').click()")
    wait("!!document.querySelector('.kc-answer')?.offsetWidth")
    assert js("document.querySelector('#codeInput').value==='draft before settings'")
    assert js("document.getElementById('pageTitle').textContent") == project.name
    assert api.code_bootstrap()["active_task_id"] == tid
    check_context()
    type_prompt("")
    js("document.querySelector('#codeModelTrigger').click()")
    wait("!!document.querySelector('#addCodeModel')?.offsetWidth")
    js("document.querySelector('#addCodeModel').click()")
    wait("!!document.querySelector('#view-models.active')?.offsetWidth")
    assert js("document.body.classList.contains('code-active') && !document.querySelector('#codeOptions')")
    switch("openCode")
    wait("!!document.querySelector('.kc-answer')?.offsetWidth")
    check_layout(expanded)
    print("Shared pages, context, mode icons and return to task verified", flush=True)
    js("document.querySelector('.sidebar-nav [data-view=history]').click()")
    wait("!!document.querySelector('#view-history.active .history-item [data-act=open]')?.offsetWidth")
    assert js("document.body.classList.contains('code-active')")
    js("document.querySelector('#view-history .history-item [data-act=open]').click()")
    wait("""!document.body.classList.contains('code-active') &&
            document.querySelector('#view-chat.active #messages')?.textContent.includes('ping')""")
    assert js("document.querySelector('#modeSwitchLabel').textContent==='Kernel AI'")
    print("Chat -> Code -> chat, project file, offline agent and terminal checks passed", flush=True)


def run(folder):
    os.environ["APPDATA"] = folder
    api = KernelAPI()
    api.developer_settings.update(force_offline=os.environ.get("TEST_TERMINAL")!="1", mock_mode=True, mock_model_picker=True, mock_delay_ms=0)
    if os.environ.get("TEST_AGENT") == "1":
        api.developer_settings.update(force_offline=False, mock_mode=False)
        api.settings["model"] = "test"
    api.settings["monitoring"] = os.environ.get("TEST_AGENT") == "1"
    project = Path(folder) / "smoke-project"
    project.mkdir()
    (project / "sample.txt").write_text("only in project", encoding="utf-8")
    (project / ".env").write_text("blocked", encoding="utf-8")
    # A saved 1px PNG avoids waiting for Image.decode() in a hidden WebView.
    image = api.store_wallpaper(
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlE"
        "QVR4AWJyLNv9HwAAAP//tRw1dQAAAAZJREFUAwAE6gJ0+Ct+6AAAAABJRU5ErkJggg=="
    )
    draft = {
        "base": os.environ.get("TEST_THEME", "dark"), "image": image,
        "values": {"frost": os.environ.get("TEST_FROST","on"), "radius": 14, "area": "main"},
    }
    api.save_appearance({"version": 1, "draft": draft, "selected": "test",
                         "profiles": [{"id": "test", "name": "Test", "theme": draft}]})
    page = Path(__file__).resolve().parents[1] / "frontend/dist/index.html"
    webview.settings["ALLOW_FILE_URLS"] = False
    window = webview.create_window("Kernel AI UI test", page.as_uri(), js_api=api, width=960, height=760,
                                   hidden=True, frameless=True, easy_drag=False, shadow=True)
    api._attach_window(window)
    from backend.services.web_security import protect_window
    protect_window(window, api, page.parent)
    from backend.services.windows_frame import install
    install(window, api)
    success = []
    def check():
        js = window.evaluate_js
        def wait(expression):
            for _ in range(120):
                if js(expression):
                    return
                time.sleep(.1)
            raise AssertionError((expression,js("document.body.innerText.slice(-400)")))
        try:
            wait("!!document.querySelector('.model-card') && !document.body.classList.contains('booting')")
            check_native_frame(window)
            assert js("document.querySelector('#view-history .page-heading').textContent.trim()") == "История"
            check_menu(js)
            check_sidebar(js, wait)
            if os.environ.get("TEST_FROST","on") == "on":
                js("document.getElementById('promptInput').focus()")
                assert js("""getComputedStyle(document.querySelector('.composer')).borderTopColor
                             === 'rgba(0, 0, 0, 0)'""")
            js("document.getElementById('promptInput').value='ping'; document.getElementById('sendButton').click()")
            wait("document.querySelector('.message.assistant')?.textContent.includes('ping')")
            # A hidden WebView can suspend the chat fade-in between animation frames.
            wait("!document.querySelector('#view-chat').classList.contains('is-empty')")
            js("document.querySelector('#sendButton').getAnimations().forEach(a=>a.finish())")
            check_code(js, wait, api, project)
            check_installation(js, wait)
            check_status_caption(js)
            js("""document.querySelector('[data-tab="appearance"]').click()""")
            wait("""!!document.querySelector('[data-route="chat"]')""")
            check_wallpaper(js, wait)
            check_hover_previews(js, wait)
            js("""document.querySelector('[data-route=sidebar]').click();
                  document.querySelector('.studio-item[data-part=side]').click()""")
            assert js("""(()=>{
                const slider=document.querySelector('[data-key="local.side.glass"] input');
                return slider.max==='100' && slider.step==='1';
            })()""")
            js("""document.querySelector('.ap-back').click();
                  document.querySelector('[data-route="chat"]').click()""")
            wait("!!document.querySelector('.studio-preview')?.shadowRoot?.querySelector('link')?.sheet")
            time.sleep(.6)
            result=js("""(()=>{
                const shadow=document.querySelector('.studio-preview').shadowRoot;
                for(const root of [document.head,shadow]){const style=document.createElement("style");style.textContent="*{transition:none!important;animation:none!important}";root.append(style)}
                for(const anim of document.querySelector(".send-button").getAnimations())anim.finish();
                const keys=['backgroundColor','borderRadius','borderColor','color','opacity','backdropFilter','backgroundImage'];
                const styles=root=>keys.map(k=>getComputedStyle(root.querySelector('.send-button'))[k]);
                return [styles(document),styles(shadow),document.body.dataset.frost]
            })()""")
            print(result,flush=True)
            assert result[0]==result[1] and result[2]==os.environ.get("TEST_FROST","on"),result
            if result[2]=="on":
                check_glass(js)
            check_native_close(window, api, wait)
            success.append(True)
        finally:
            if not window.events.closed.is_set():
                api.close_window()
    webview.start(check, gui="edgechromium",private_mode=True,storage_path=str(Path(folder)/"webview"))
    api.close()
    if not success:
        raise RuntimeError("WebView2 smoke test failed")

if __name__=="__main__":
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder:
        from backend import core
        from contextlib import ExitStack
        with ExitStack() as stack:
            fixture = os.environ.get("TEST_AGENT") == "1"
            stack.enter_context(patch.object(KernelAPI, "get_metrics", lambda self: {
                "cpu_load": "8%", "gpu_load": "10%", "ram": "53%",
            }))
            for name, value in {"find_ollama":None, "is_running":fixture,
                                "installed_models":{"test"} if fixture else set(),
                                "model_loaded":True, "model_capabilities":{"tools"},
                                "model_context_limit":32768}.items():
                stack.enter_context(patch.object(core, name, return_value=value))
            stack.enter_context(patch.object(core, "ollama_request", side_effect=fixture_response))
            run(folder)






