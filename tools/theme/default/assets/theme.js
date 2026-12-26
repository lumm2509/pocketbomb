// Updates only a part of the page instead of loading it again (without JS everything works too).
//
// The server renders the section again with the new url or after the submitted form, and the element
// with the same data-update is replaced. The links and forms use the closest one, or the one of data-updates.
(function () {
  var requests = new WeakMap()

  function findTarget(node) {
    var id = node.dataset.updates
    var target = id ? document.querySelector('[data-update="' + CSS.escape(id) + '"]') : node.closest("[data-update]") || node.querySelector("[data-update]")
    var section = target && target.closest(".pb-section")
    return section && { element: target, id: target.dataset.update, section: section.id.replace(/^section-/, "") }
  }

  // Returns whether there was something to replace.
  function replace(target, html) {
    var next = html && new DOMParser().parseFromString(html, "text/html").querySelector('[data-update="' + CSS.escape(target.id) + '"]')
    if (!next) return false
    target.element.replaceWith(next)
    var focus = next.querySelector("[autofocus]")
    if (focus) focus.focus()
    return true
  }

  function request(target, url, options, param) {
    var previous = requests.get(target.element)
    if (previous) previous.abort()
    var controller = new AbortController()
    requests.set(target.element, controller)
    target.element.setAttribute("aria-busy", "true")
    url = new URL(url, location.href)
    url.hash = ""
    url.searchParams.set(param, target.section)
    options.signal = controller.signal
    return fetch(url, options).finally(function () {
      if (requests.get(target.element) === controller) target.element.removeAttribute("aria-busy")
    })
  }

  function load(target, url) {
    return request(target, url, {}, "section_id").then(function (res) {
      return res.ok ? res.text() : ""
    }).then(function (html) {
      if (!replace(target, html)) return location.assign(url)
      history.pushState({}, "", url)
    }).catch(function (err) {
      if (err.name !== "AbortError") location.assign(url)
    })
  }

  function submit(target, form, data) {
    return request(target, location.href, { method: "POST", body: data }, "sections").then(function (res) {
      return res.json()
    }).then(function (result) {
      if (result.redirect) return location.assign(result.redirect)
      if (!result.sections) return HTMLFormElement.prototype.submit.call(form) // the form wasn't processed
      if (!replace(target, result.sections[target.section])) location.reload()
    })
  }

  document.addEventListener("click", function (e) {
    var link = e.target.closest(".pagination a[href]")
    if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    var target = findTarget(link)
    if (!target) return
    e.preventDefault()
    load(target, link.href).then(function () {
      var section = document.getElementById("section-" + target.section)
      if (section) section.scrollIntoView({ block: "start" })
    })
  })

  document.addEventListener("submit", function (e) {
    var form = e.target
    if (e.defaultPrevented) return
    var target = findTarget(form)
    if (!target) return
    e.preventDefault()
    var data = new FormData(form, e.submitter)
    if ((form.getAttribute("method") || "get").toLowerCase() === "get") {
      var url = new URL(form.getAttribute("action") || location.pathname, location.href)
      url.search = new URLSearchParams(data)
      load(target, url.href)
    } else if (!target.element.hasAttribute("aria-busy")) { // never twice
      form.dispatchEvent(new CustomEvent("pb:submit", { bubbles: true, detail: { data: data } }))
      submit(target, form, data).catch(console.error)
    }
  })

  addEventListener("popstate", function () { location.reload() })
})()
