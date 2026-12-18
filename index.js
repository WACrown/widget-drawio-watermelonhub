
const imageContainer = document.querySelector('.fullscreen-image');
const blockId = getBlockIdFromParentDom();
let currentImageUrl = null;
// 从iframe的父Dom获取块ID
function getBlockIdFromParentDom() {
  const parentDom = window.frameElement?.parentElement?.parentElement;
  return parentDom?.getAttribute("data-node-id") || null;
}

function getSvg(blockId) {
    return fetch("/api/file/getFile", {
        method: "POST",
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            path: `data/assets/${blockId}-drawio.svg`,
        }),
    }).then((response) => {
        // 检查响应状态
        if (response.status !== 200) {
            return null;
        }
        return response.blob();
    });
}

//连接资源到块，否则svg会变为未引用资源。而且这个属性名称必须是custom-data-assets，属性值必须是assets/...
async function linkResource(blockId) {
    return fetch("/api/attr/setBlockAttrs", {
        method: "POST",
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(
            {
                id: blockId,
                attrs: {
                    "custom-data-assets": `assets/${blockId}-drawio.svg`,
                }
            }),
    });
}

function showSvg(blockId) {
    getSvg(blockId).then(blob => {
        if (!blob) return;

        const oldImageUrl = currentImageUrl;
        currentImageUrl = URL.createObjectURL(blob);
        imageContainer.src = currentImageUrl;

        if (oldImageUrl) {
            URL.revokeObjectURL(oldImageUrl);
        }

        // 添加错误处理
        imageContainer.onerror = function() {
            console.error("图片加载失败");
        };
    });
}

// 获取思源主窗口，用于复用原生的 Viewer 预览组件
function getSiyuanWindow() {
    try {
        if (window.parent && window.parent !== window && window.parent.document) {
            return window.parent;
        }
    } catch (e) {
        // 跨域时退回当前窗口
    }
    return window;
}

// 加载思源自带的 Viewer.js
function loadViewer(win) {
    if (win.Viewer) {
        return Promise.resolve(win.Viewer);
    }
    return new Promise((resolve, reject) => {
        const doc = win.document;
        let script = doc.getElementById('protyleViewerScript');
        const handleLoad = () => {
            if (win.Viewer) {
                resolve(win.Viewer);
            } else {
                reject(new Error("Viewer.js 加载失败"));
            }
        };
        if (script) {
            script.addEventListener('load', handleLoad, { once: true });
            return;
        }
        script = doc.createElement('script');
        script.id = 'protyleViewerScript';
        script.src = '/stage/protyle/js/viewerjs/viewer.js?v=1.14.0';
        script.addEventListener('load', handleLoad, { once: true });
        script.addEventListener('error', () => reject(new Error("Viewer.js 加载失败")), { once: true });
        doc.head.appendChild(script);
    });
}

// 使用思源原生图片预览的方式放大显示
async function openImagePreview(src) {
    if (!src) return;

    const win = getSiyuanWindow();
    try {
        const Viewer = await loadViewer(win);
        const doc = win.document;
        const source = doc.createElement('img');
        source.src = src;
        let viewer = null;
        let cleanedUp = false;

        const cleanup = () => {
            if (cleanedUp) return;
            cleanedUp = true;
            if (win.siyuan && win.siyuan.viewer === viewer) {
                win.siyuan.viewer = null;
            }
            // 延迟销毁，避免在 Viewer 自身的 hidden 回调中重复销毁
            setTimeout(() => {
                try {
                    if (viewer) viewer.destroy();
                } catch (e) {
                    console.error(e);
                }
            }, 0);
        };

        viewer = new Viewer(source, {
            title: [1, (image, imageData) => {
                const width = imageData.naturalWidth;
                const height = imageData.naturalHeight;
                return width && height ? `${width} × ${height}` : "";
            }],
            button: false,
            navbar: false,
            transition: false,
            magnifier: false,
            toolbar: {
                zoomIn: true,
                zoomOut: true,
                oneToOne: true,
                reset: true,
                rotateLeft: true,
                rotateRight: true,
                flipHorizontal: true,
                flipVertical: true,
            },
            ready: () => {
                // 与原生预览一致：保证预览层位于思源所有界面之上
                let zIndex = 2015;
                doc.querySelectorAll("body > *").forEach((element) => {
                    const value = parseInt(win.getComputedStyle(element).zIndex, 10);
                    if (!isNaN(value)) {
                        zIndex = Math.max(zIndex, value);
                    }
                });
                zIndex += 1;
                if (win.siyuan) {
                    win.siyuan.zIndex = zIndex;
                }
                viewer.viewer.style.zIndex = String(zIndex);

                const languages = (win.siyuan && win.siyuan.languages) || {};
                const labels = {
                    "zoom-in": languages.zoomIn || "放大",
                    "zoom-out": languages.zoomOut || "缩小",
                    "one-to-one": languages.pageScaleActual || "实际大小",
                    "reset": languages.reset || "重置",
                    "rotate-left": languages.rotateCcw || "向左旋转",
                    "rotate-right": languages.rotateCw || "向右旋转",
                    "flip-horizontal": languages.imageFlipHorizontal || "水平翻转",
                    "flip-vertical": languages.imageFlipVertical || "垂直翻转",
                };
                Object.entries(labels).forEach(([action, label]) => {
                    const button = viewer.toolbar.querySelector(`.viewer-${action}`);
                    if (button) {
                        button.classList.add("ariaLabel");
                        button.setAttribute("aria-label", label);
                        button.setAttribute("data-position", "north");
                    }
                });
            },
            hidden: cleanup,
        });

        if (win.siyuan) {
            win.siyuan.viewer = viewer;
        }
        viewer.show();
    } catch (e) {
        console.error(e);
    }
}

// 页面加载完成后执行
document.addEventListener('DOMContentLoaded', function() {
    linkResource(blockId);
	const editBtn = document.getElementById('editBtn');

    // 获取块ID
    
    showSvg(blockId);

    // 双击放大预览，交互与思源原生图片一致
    imageContainer.addEventListener('dblclick', function(event) {
        event.preventDefault();
        openImagePreview(currentImageUrl);
    });

    editBtn.addEventListener('click', function() {
		// 定义draw.io编辑器的URL，参数embed=1和proto=json是关键
		const drawIoUrl = `iframe.html?siyuan-blockid=${encodeURIComponent(blockId)}`;	
		window.open(drawIoUrl, 'drawio-editor');
	});
    refreshBtn.addEventListener('click', function() {
		showSvg(blockId);
	});
});

