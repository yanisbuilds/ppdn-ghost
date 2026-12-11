(() => {
    const root = document.documentElement;
    const $ = (selector) => document.querySelector(selector);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.classList.add("js");

    // Cards and panels fade up as they scroll into view
    const reveal = document.querySelectorAll("[data-reveal]");
    if (!still && "IntersectionObserver" in window) {
        const seen = new IntersectionObserver((entries) => {
            entries.filter((e) => e.isIntersecting).forEach((e, i) => {
                e.target.style.transitionDelay = `${i * 70}ms`;
                e.target.classList.add("is-visible");
                // Drop the delay afterwards so hover stays instant
                setTimeout(() => { e.target.style.transitionDelay = ""; }, 900);
                seen.unobserve(e.target);
            });
        }, { rootMargin: "0px 0px -40px" });
        reveal.forEach((el) => seen.observe(el));
    } else {
        reveal.forEach((el) => el.classList.add("is-visible"));
    }

    // Chevrons for the featured row, each shown only when there is more that way
    document.querySelectorAll("[data-carousel]").forEach((carousel) => {
        const row = carousel.querySelector(".grid-featured");
        const [back, forward] = carousel.querySelectorAll("[data-step]");
        const update = () => {
            back.hidden = row.scrollLeft < 2;
            forward.hidden = row.scrollLeft + row.clientWidth > row.scrollWidth - 2;
        };
        [back, forward].forEach((button) => button.addEventListener("click", () => {
            row.scrollBy({ left: Number(button.dataset.step) * row.clientWidth * 0.8, behavior: still ? "auto" : "smooth" });
        }));
        row.addEventListener("scroll", update, { passive: true });
        addEventListener("resize", update);
        update();
    });

    // Header background, reading progress and back-to-top
    const toTop = $(".to-top");
    const content = $(".post-template .gh-content");
    const onScroll = () => {
        root.classList.toggle("is-scrolled", scrollY > 8);
        toTop.classList.toggle("is-visible", scrollY > 600);
        if (content) {
            const box = content.getBoundingClientRect();
            const span = box.height - innerHeight;
            const done = span > 0 ? -box.top / span : Number(box.bottom <= innerHeight);
            root.style.setProperty("--progress", Math.min(1, Math.max(0, done)));
        }
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    toTop.addEventListener("click", () => scrollTo({ top: 0, behavior: still ? "auto" : "smooth" }));

    // Things that stick under the site header need its height
    const siteHeader = $(".site-header");
    if (siteHeader) {
        const measure = () => root.style.setProperty("--header-h", `${siteHeader.offsetHeight}px`);
        if ("ResizeObserver" in window) new ResizeObserver(measure).observe(siteHeader);
        measure();
    }

    // Mobile menu
    const toggle = $(".menu-toggle");
    const setMenu = (open) => {
        toggle.setAttribute("aria-expanded", String(open));
        root.classList.toggle("menu-open", open);
    };
    toggle.addEventListener("click", () => setMenu(toggle.getAttribute("aria-expanded") !== "true"));
    addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

    // Fall back to the burger on desktop when the nav does not fit on one line
    const row = $(".site-header-row");
    const fitNav = () => {
        if (!row) return;
        root.classList.remove("nav-collapsed", "nav-tight");
        if (innerWidth <= 960) return;
        const over = () => row.scrollWidth > row.clientWidth + 1;
        if (over()) root.classList.add("nav-tight");
        if (over()) { root.classList.remove("nav-tight"); root.classList.add("nav-collapsed"); }
        else setMenu(false);
    };
    let fitFrame;
    addEventListener("resize", () => { cancelAnimationFrame(fitFrame); fitFrame = requestAnimationFrame(fitNav); });
    if (document.fonts) document.fonts.ready.then(fitNav);
    const logo = $(".brand-logo");
    if (logo && !logo.complete) logo.addEventListener("load", fitNav);
    fitNav();

    // "On this page" box for longer posts
    if (content) {
        const headings = content.querySelectorAll(":scope > h2[id], :scope > h3[id]");
        if (headings.length >= 3) {
            const box = document.createElement("details");
            box.className = "toc";
            box.innerHTML = "<summary>On this page</summary><ul></ul>";
            headings.forEach((h) => {
                const item = document.createElement("li");
                const link = document.createElement("a");
                item.className = h.tagName.toLowerCase();
                link.href = `#${h.id}`;
                link.textContent = h.textContent;
                item.append(link);
                box.lastElementChild.append(item);
            });
            content.prepend(box);
        }
    }

    // Syntax highlighting, only for blocks given a language, so command output stays plain
    if (window.hljs) {
        // The stock bash grammar skips flags and tools like docker, and colours the "rm" in --rm
        hljs.getLanguage("bash").contains.unshift(
            { className: "attr", begin: /(?<=\s)--?[A-Za-z][\w-]*/ },
            { className: "title", begin: /(?<=^[ \t]*|[|;&'][ \t]*)(?:sudo|docker|ssh|scp|rsync|git|curl|wget|tar|busybox|apt-get|apt|systemctl|npm)(?![\w.-])/ },
        );
        document.querySelectorAll('.gh-content pre code[class*="language-"]').forEach((code) => hljs.highlightElement(code));
    }

    // Copy buttons for the post link and code blocks
    if (navigator.clipboard) {
        const copy = (button, text) => {
            navigator.clipboard.writeText(text).then(() => {
                const label = button.dataset.label || (button.dataset.label = button.textContent);
                button.textContent = "Copied";
                setTimeout(() => { button.textContent = label; }, 1500);
            });
        };
        document.querySelectorAll("[data-copy-link]").forEach((button) => {
            button.hidden = false;
            button.addEventListener("click", () => copy(button, location.href));
        });
        document.querySelectorAll(".gh-content pre").forEach((pre) => {
            const code = pre.textContent;
            const button = document.createElement("button");
            button.type = "button";
            button.className = "copy-code";
            button.textContent = "Copy";
            button.addEventListener("click", () => copy(button, code));
            pre.append(button);
        });
    }
})();
