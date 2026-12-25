import GameController
import ObjectiveC
import UIKit
import WebKit

// Télé (docs/TELE_RECHERCHE.md, décisions d'Elhadji du 28/11/2026), allumée par src/tv.ts.
// Quand une télé se connecte (câble USB-C → HDMI ou AirPlay « Recopie de l'écran ») :
// - toute l'interface de l'app (React Native, lecteur du stream, émulateurs) passe dans une fenêtre sur la télé ;
// - l'iPhone affiche un écran au repos (« Playing on TV », batterie, heure ; maquette « overrrrhere · Télé » validée
//   le 28/11/2026, docs/ECRANS.md section 10). Sans manette : « No controller » et « Play on iPhone », qui ramène
//   l'app sur le téléphone (la télé recopie alors l'iPhone) ; dès qu'une manette revient, l'app repasse sur la télé.
// Télé débranchée : l'interface revient sur l'iPhone, sans rien relancer.
//
// Qualité de l'image (revue du 28/11/2026, après un premier essai en AirPlay au texte flou) :
// 1. Résolution : la télé reçoit du 1080p (le meilleur mode jusqu'à 1080 lignes ; AirPlay ne recopie pas au-delà,
//    et une télé 4K agrandit proprement du 1080p). Le mode préféré de la télé sinon.
// 2. Pixels exacts : pas de réduction de toute l'image pour les télés qui rognent leurs bords (overscan) ;
//    l'app se place à l'intérieur de la zone visible (`insetBounds`), sur des pixels entiers.
// 3. Taille : l'app est dessinée pour 852 × 393 points (iPhone en paysage). Sur la télé, elle garde au moins
//    852 de large et 393 de haut (852 × 479 en 16:9) et elle est agrandie pour remplir l'écran.
// 4. Netteté : ce qui se dessine soi-même (texte, icônes SVG) est dessiné à l'échelle finale de la télé
//    (×2,25 en 1080p) au lieu de l'échelle 1 d'une télé, sinon il est dessiné petit puis agrandi, donc flou.
//    Chaque vue qui entre dans une fenêtre (UIView.didMoveToWindow, interceptée dès la première télé) prend
//    l'échelle de sa fenêtre ; une vérification toutes les 2 s rattrape ce qui aurait été remis à zéro.
//    Le reste n'en a pas besoin : fonds, bordures, ombres et dégradés sont dessinés par iOS à la résolution de
//    l'écran, et React Native prépare ses images de bordure et d'ombre à l'échelle de l'iPhone (×3, plus fin).
//    Les vues de WebKit (GeForce NOW) gardent la leur : l'échelle de la fenêtre (displayScale) leur est donnée.
// 5. Émulateurs : ils lisent l'échelle de la télé (clé `overrrrhereDrawScale` sur la fenêtre) et se calent sur
//    l'image de la télé (modules/retro/ios/RetroView.swift).
//
// Sans scènes iOS (le modèle d'app d'Expo 57 n'en déclare pas) : UIScreen suffit. Avec Xcode 27, il faudra
// passer par UISceneAccessory.externalNonInteractive (Apple, « Presenting content on a connected display »).
final class TvDisplay {
  static let shared = TvDisplay()
  static let designSize = CGSize(width: 852, height: 393)
  static let scaleKey = "overrrrhereDrawScale" // lue par modules/retro/ios/RetroView.swift

  // Appelé à chaque branchement / débranchement, pour le JavaScript (taille de la télé en points de l'app).
  var onChange: (([String: Any]) -> Void)?

  private var enabled = false
  private var observers: [NSObjectProtocol] = []
  private var tvWindow: TvWindow?
  // L'écran de la télé lui-même : à sa déconnexion, iOS a déjà rapatrié la fenêtre sur l'iPhone (tvWindow.screen
  // n'est plus la télé), d'où ce repère à part (test du 28/11/2026 : l'iPhone restait sur « Playing on TV »).
  private var tvScreen: UIScreen?
  private var container: TvContainerViewController?
  private var appRoot: UIViewController?
  private var rootMask: UIView.AutoresizingMask = []
  private weak var rest: TvRestViewController?
  private var reconcileTimer: Timer?
  // « Play on iPhone » : la télé encore branchée que l'app a quittée ; une manette qui se connecte l'y ramène.
  private var declinedScreen: UIScreen?
  private var fixesAfterAttach = 0 // vues remises à l'échelle par la vérification périodique (diagnostic)
  private var worstScale: CGFloat = .greatestFiniteMagnitude // plus petite échelle vue avant correction (diagnostic)

  // Réglage Appearance › 24-hour clock, reçu du JavaScript, pour l'heure de l'écran au repos.
  var clock24 = true {
    didSet { rest?.clock24 = clock24 }
  }

  func setEnabled(_ on: Bool) {
    guard on != enabled else { return }
    enabled = on
    let center = NotificationCenter.default
    if on {
      observers = [
        center.addObserver(forName: UIScreen.didConnectNotification, object: nil, queue: .main) { [weak self] note in
          guard let screen = note.object as? UIScreen else { return }
          self?.declinedScreen = nil // nouvelle télé (ou la même rebranchée) : on y va
          self?.attach(to: screen)
        },
        center.addObserver(forName: UIScreen.didDisconnectNotification, object: nil, queue: .main) { [weak self] note in
          guard let screen = note.object as? UIScreen else { return }
          if screen === self?.declinedScreen { self?.declinedScreen = nil }
          if screen === self?.tvScreen { self?.detach() }
        },
        center.addObserver(forName: .GCControllerDidConnect, object: nil, queue: .main) { [weak self] _ in
          self?.controllersChanged(gone: nil)
        },
        center.addObserver(forName: .GCControllerDidDisconnect, object: nil, queue: .main) { [weak self] note in
          self?.controllersChanged(gone: note.object as? GCController)
        },
        center.addObserver(forName: UIScreen.modeDidChangeNotification, object: nil, queue: .main) { [weak self] note in
          if let screen = note.object as? UIScreen, screen === self?.tvScreen { self?.relayout() }
        },
      ]
      if let screen = UIScreen.screens.first(where: { $0 !== UIScreen.main }) { attach(to: screen) }
    } else {
      observers.forEach { center.removeObserver($0) }
      observers.removeAll()
      declinedScreen = nil
      detach()
    }
  }

  // ---------- Manette ----------

  static func hasController(excluding gone: GCController? = nil) -> Bool {
    GCController.controllers().contains { $0 !== gone && $0.extendedGamepad != nil }
  }

  private func controllersChanged(gone: GCController?) {
    let connected = Self.hasController(excluding: gone)
    rest?.controllerConnected = connected
    // Revenu sur l'iPhone avec « Play on iPhone » : dès qu'une manette se connecte, l'app repasse sur la télé.
    if connected, tvWindow == nil, let screen = declinedScreen, UIScreen.screens.contains(where: { $0 === screen }) {
      declinedScreen = nil
      attach(to: screen)
    }
  }

  // « Play on iPhone » (écran au repos, sans manette) : l'app revient sur le téléphone, la télé reste branchée
  // et iOS y recopie l'écran de l'iPhone.
  func playOnPhone() {
    guard tvWindow != nil, let screen = tvScreen else { return }
    declinedScreen = screen
    detach()
  }

  // ---------- Géométrie ----------

  struct Geometry: Equatable {
    var content: CGRect // zone de la télé où se pose l'app (points de la télé, bords sur des pixels entiers)
    var zoom: CGFloat // agrandissement de l'app
    var logical: CGSize // taille de l'app en points de l'app (852 × 479 en 16:9)
    var drawScale: CGFloat // pixels de la télé par point de l'app
  }

  static func geometry(for screen: UIScreen, bounds: CGRect) -> Geometry {
    var area = bounds
    if screen.overscanCompensation == .insetBounds {
      area = area.inset(by: screen.overscanCompensationInsets)
    }
    // Bords sur des pixels entiers : sinon toute l'image est décalée d'une fraction de pixel, donc adoucie.
    let s = max(screen.scale, 1)
    let minX = (area.minX * s).rounded(.up) / s
    let minY = (area.minY * s).rounded(.up) / s
    let maxX = (area.maxX * s).rounded(.down) / s
    let maxY = (area.maxY * s).rounded(.down) / s
    area = CGRect(x: minX, y: minY, width: max(maxX - minX, 1), height: max(maxY - minY, 1))
    let zoom = min(area.width / designSize.width, area.height / designSize.height)
    return Geometry(
      content: area,
      zoom: zoom,
      logical: CGSize(width: area.width / zoom, height: area.height / zoom),
      drawScale: s * zoom)
  }

  // 1080p au plus : le plus grand mode jusqu'à 1080 lignes (AirPlay ne recopie pas au-delà ; en 4K, plus lourd
  // pour l'iPhone et parfois limité à 30 images/s par l'adaptateur). Sinon le mode préféré de la télé.
  static func bestMode(for screen: UIScreen) -> UIScreenMode? {
    let upToFullHD = screen.availableModes.filter { $0.size.height <= 1080.5 }
    return upToFullHD.max { $0.size.width * $0.size.height < $1.size.width * $1.size.height } ?? screen.preferredMode
  }

  // ---------- Branchement ----------

  private func appWindow() -> UIWindow? {
    if let window = UIApplication.shared.delegate?.window ?? nil { return window }
    return UIApplication.shared.windows.first { $0.screen === UIScreen.main && !$0.isHidden }
  }

  private func attach(to screen: UIScreen) {
    if tvWindow != nil, !tvStillConnected() { detach() } // une télé partie sans prévenir
    guard tvWindow == nil, let window = appWindow(), let root = window.rootViewController else { return }
    UIView.installTvScaleHook()

    if let mode = Self.bestMode(for: screen), mode != screen.currentMode { screen.currentMode = mode }
    screen.overscanCompensation = .insetBounds

    let tv = TvWindow(frame: .zero)
    tv.screen = screen
    tv.frame = screen.bounds
    let g = Self.geometry(for: screen, bounds: tv.bounds)
    tv.apply(drawScale: g.drawScale)
    let container = TvContainerViewController()
    container.geometry = g
    tv.rootViewController = container
    tv.isHidden = false

    // L'interface quitte l'iPhone pour la télé, dans le même tour de boucle : les vues qui réagissent à leur
    // fenêtre (les émulateurs) ne voient qu'un changement de fenêtre, pas un départ.
    let rest = TvRestViewController()
    rest.controllerConnected = Self.hasController()
    rest.clock24 = clock24
    rootMask = root.view.autoresizingMask
    window.rootViewController = rest
    container.show(root)

    tvWindow = tv
    tvScreen = screen
    self.container = container
    appRoot = root
    self.rest = rest
    fixesAfterAttach = 0
    worstScale = .greatestFiniteMagnitude
    Self.rescale(tv)
    startReconcile()
    report()
  }

  private func detach() {
    reconcileTimer?.invalidate()
    reconcileTimer = nil
    guard let tv = tvWindow else { return }
    if let root = appRoot, let window = appWindow() {
      // La vue reste dans la fenêtre de la télé jusqu'à ce que l'iPhone la reprenne : un seul changement de fenêtre.
      root.willMove(toParent: nil)
      root.removeFromParent()
      root.view.transform = .identity
      root.view.autoresizingMask = rootMask
      window.rootViewController = root
      root.view.frame = window.bounds
      Self.rescale(window)
    }
    tv.isHidden = true
    tvWindow = nil
    tvScreen = nil
    container = nil
    appRoot = nil
    rest = nil
    report()
  }

  // La télé a changé de mode (résolution) : nouvelle géométrie, nouvelle échelle de dessin.
  private func relayout() {
    guard let tv = tvWindow, let screen = tvScreen, let container = container else { return }
    tv.frame = screen.bounds
    let g = Self.geometry(for: screen, bounds: tv.bounds)
    tv.apply(drawScale: g.drawScale)
    container.geometry = g
    Self.rescale(tv)
    report()
  }

  // Filet de sécurité : si iOS remet l'échelle d'une vue à celle de la télé, elle est corrigée dans les 2 s.
  private func startReconcile() {
    reconcileTimer?.invalidate()
    reconcileTimer = Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { [weak self] _ in
      guard let self = self, let tv = self.tvWindow, let screen = self.tvScreen else { return }
      // Télé partie sans que la notification soit arrivée : l'app revient sur l'iPhone.
      if !self.tvStillConnected() { return self.detach() }
      // Zone visible de la télé changée sans prévenir (overscan, mode) : nouvelle mise en place.
      if tv.frame != screen.bounds || Self.geometry(for: screen, bounds: screen.bounds) != self.container?.geometry {
        self.relayout()
      }
      self.worstScale = min(self.worstScale, Self.lowestScale(tv)) // avant correction
      let fixed = Self.rescale(tv)
      if fixed > 0 {
        self.fixesAfterAttach += fixed
        NSLog("[tv] %ld vue(s) remise(s) à l'échelle de la télé", fixed)
      }
    }
  }

  private func tvStillConnected() -> Bool {
    guard let screen = tvScreen else { return false }
    return UIScreen.screens.contains { $0 === screen }
  }

  // ---------- Échelle de dessin des vues ----------

  private static let baseDraw = class_getMethodImplementation(UIView.self, #selector(UIView.draw(_:)))
  private static var drawsCache: [ObjectIdentifier: Bool] = [:]

  // La vue dessine-t-elle elle-même son contenu (draw(_:)) ? Texte de React Native, icônes SVG.
  static func drawsItself(_ view: UIView) -> Bool {
    let cls: AnyClass = type(of: view)
    let id = ObjectIdentifier(cls)
    if let known = drawsCache[id] { return known }
    let draws = class_getMethodImplementation(cls, #selector(UIView.draw(_:))) != baseDraw
    drawsCache[id] = draws
    return draws
  }

  static func insideWebView(_ view: UIView) -> Bool {
    var current: UIView? = view
    while let v = current {
      if v is WKWebView { return true }
      current = v.superview
    }
    return false
  }

  // Échelle de dessin : celle de la télé dans la fenêtre de la télé, celle de l'iPhone ailleurs. true si changée.
  @discardableResult
  static func adjust(_ view: UIView) -> Bool {
    guard let window = view.window, drawsItself(view), !insideWebView(view) else { return false }
    let target = (window as? TvWindow)?.drawScale ?? window.screen.scale
    guard abs(view.contentScaleFactor - target) > 0.001 else { return false }
    view.contentScaleFactor = target
    view.setNeedsDisplay()
    return true
  }

  // Toute une fenêtre (ou une branche) : nombre de vues corrigées.
  @discardableResult
  static func rescale(_ view: UIView) -> Int {
    var fixed = adjust(view) ? 1 : 0
    for sub in view.subviews { fixed += rescale(sub) }
    return fixed
  }

  private static func countDrawn(_ view: UIView) -> Int {
    view.subviews.reduce(drawsItself(view) && !insideWebView(view) ? 1 : 0) { $0 + countDrawn($1) }
  }

  // Plus petite échelle réelle parmi les vues qui se dessinent (diagnostic : doit valoir celle de la télé).
  // Lue juste avant chaque vérification : montre ce qui a pu rester flou entre deux vérifications.
  private static func lowestScale(_ view: UIView) -> CGFloat {
    let own: CGFloat = drawsItself(view) && !insideWebView(view) ? view.contentScaleFactor : .greatestFiniteMagnitude
    return view.subviews.reduce(own) { min($0, lowestScale($1)) }
  }

  // ---------- État pour le JavaScript et diagnostic ----------

  // Le diagnostic (mode, échelle, vues corrigées) ne s'affiche plus sur l'iPhone : il reste dans les journaux.
  private func report() {
    onChange?(state())
    if tvWindow != nil { NSLog("[tv] %@", describe()) }
  }

  func state() -> [String: Any] {
    guard tvWindow != nil, let screen = tvScreen, let g = container?.geometry else { return ["connected": false] }
    let mode = screen.currentMode?.size ?? .zero
    return [
      "connected": true,
      "width": Double(g.logical.width),
      "height": Double(g.logical.height),
      "modeWidth": Double(mode.width),
      "modeHeight": Double(mode.height),
      "fps": screen.maximumFramesPerSecond,
      "drawScale": Double(g.drawScale),
    ]
  }

  private func describe() -> String {
    guard let tv = tvWindow, let screen = tvScreen, let g = container?.geometry else { return "" }
    let mode = screen.currentMode?.size ?? .zero
    let modes = screen.availableModes.map { "\(Int($0.size.width))×\(Int($0.size.height))" }.joined(separator: " ")
    let inset = screen.overscanCompensationInsets
    let overscan = inset == .zero ? "0" : "\(Int(inset.top))/\(Int(inset.left))/\(Int(inset.bottom))/\(Int(inset.right))"
    // Interpolation plutôt que String(format:) : pas de piège sur la taille des entiers.
    let size = "\(Int(mode.width))×\(Int(mode.height))"
    let app = "\(Int(g.logical.width.rounded()))×" + String(format: "%.1f", Double(g.logical.height))
    let scale = String(format: "%.3f", Double(g.drawScale))
    let lowest = worstScale == .greatestFiniteMagnitude ? "-" : String(format: "%.3f", Double(worstScale))
    return "TV \(size) · \(screen.maximumFramesPerSecond) Hz · overscan \(overscan) · app \(app) · ×\(scale)"
      + " · text \(Self.countDrawn(tv)) (min ×\(lowest)) · fixes \(fixesAfterAttach)\nmodes \(modes)"
  }
}

// Fenêtre posée sur la télé : retient l'échelle de dessin de ses vues, et la donne aux autres modules.
final class TvWindow: UIWindow {
  private(set) var drawScale: CGFloat = 1

  func apply(drawScale: CGFloat) {
    self.drawScale = drawScale
    layer.setValue(NSNumber(value: Double(drawScale)), forKey: TvDisplay.scaleKey)
    if #available(iOS 17.0, *) {
      traitOverrides.displayScale = drawScale // WebKit et les images système choisissent leur finesse d'après elle
    }
  }
}

extension UIView {
  private static var tvHookInstalled = false

  // Une seule fois, à la première télé.
  // Premier essai (build cb46b453, diagnostic « fixes 142 ») : iOS remettait l'échelle de la télé (×1) à des vues
  // juste après leur arrivée, et la vérification toutes les 2 s les rattrapait (texte flou jusqu'à 2 s).
  // D'où deux prises en plus : toute nouvelle échelle donnée à une vue de la télé est remplacée par la bonne
  // (setContentScaleFactor), et l'échelle est revue au tour de boucle qui suit l'arrivée de la vue.
  static func installTvScaleHook() {
    guard !tvHookInstalled else { return }
    tvHookInstalled = true
    exchangeForTv(#selector(UIView.didMoveToWindow), #selector(UIView.tv_didMoveToWindow))
    exchangeForTv(#selector(setter: UIView.contentScaleFactor), #selector(UIView.tv_setContentScaleFactor(_:)))
  }

  private static func exchangeForTv(_ originalSelector: Selector, _ replacementSelector: Selector) {
    guard let original = class_getInstanceMethod(UIView.self, originalSelector),
          let replacement = class_getInstanceMethod(UIView.self, replacementSelector) else { return }
    method_exchangeImplementations(original, replacement)
  }

  @objc func tv_didMoveToWindow() {
    tv_didMoveToWindow() // après l'échange, c'est le didMoveToWindow d'origine
    TvDisplay.adjust(self)
    if window is TvWindow, TvDisplay.drawsItself(self) {
      DispatchQueue.main.async { [weak self] in
        if let view = self { TvDisplay.adjust(view) }
      }
    }
  }

  @objc func tv_setContentScaleFactor(_ scale: CGFloat) {
    // Après l'échange, tv_setContentScaleFactor est le réglage d'origine.
    if let tv = window as? TvWindow, TvDisplay.drawsItself(self), !TvDisplay.insideWebView(self) {
      tv_setContentScaleFactor(tv.drawScale)
    } else {
      tv_setContentScaleFactor(scale)
    }
  }
}

// Fenêtre de la télé : l'interface de l'app à sa taille en points, posée sur des pixels entiers et agrandie.
final class TvContainerViewController: UIViewController {
  private var content: UIViewController?

  var geometry: TvDisplay.Geometry? {
    didSet {
      if geometry != oldValue, isViewLoaded { view.setNeedsLayout() }
    }
  }

  func show(_ child: UIViewController) {
    content = child
    addChild(child)
    child.view.autoresizingMask = [] // c'est nous qui la plaçons (avec un agrandissement)
    child.view.translatesAutoresizingMaskIntoConstraints = true
    view.addSubview(child.view)
    child.didMove(toParent: self)
    view.setNeedsLayout()
    view.layoutIfNeeded()
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    guard let content = content, let g = geometry else { return }
    let bounds = CGRect(origin: .zero, size: g.logical)
    let center = CGPoint(x: g.content.midX, y: g.content.midY)
    let transform = CGAffineTransform(scaleX: g.zoom, y: g.zoom)
    let child: UIView = content.view
    if child.bounds == bounds, child.center == center, child.transform == transform { return }
    child.transform = .identity
    child.bounds = bounds
    child.center = center
    child.transform = transform
  }

  override var prefersStatusBarHidden: Bool { true }
}

