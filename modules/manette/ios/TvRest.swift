import AVFoundation
import UIKit

// Écran au repos de l'iPhone pendant le jeu sur la télé (maquette « overrrrhere · Télé », écrans « iPhone · au repos »
// et « iPhone · sans manette », validée le 28/11/2026 ; docs/ECRANS.md section 10). Posé par TvDisplay.swift.
// - Avec manette : fond noir pur (pixels éteints sur l'OLED), batterie et heure en haut à droite, télé au trait avec le
//   logo, « Playing on TV » et la façon de revenir (câble ou AirPlay, d'après la sortie du son). Après 10 s : tout passe
//   à 34 %, batterie et heure descendent sous le titre et le bloc glisse très lentement (pour ne pas marquer l'écran).
//   Un toucher rallume. La luminosité de l'iPhone n'est pas touchée.
// - Sans manette : manette barrée, « No controller », et « Play on iPhone » qui ramène l'app sur le téléphone.
final class TvRestViewController: UIViewController {
  var controllerConnected = true {
    didSet {
      guard isViewLoaded, controllerConnected != oldValue else { return }
      wake()
    }
  }
  var clock24 = true {
    didSet { if isViewLoaded { updateStatus() } }
  }

  private let content = UIView() // tout ce qui s'atténue ensemble
  private let statusRow = UIStackView()
  private let battery = UIStackView()
  private let batteryIcon = UIImageView()
  private let batteryLabel = UILabel()
  private let clockLabel = UILabel()
  private let block = UIStackView() // le bloc du centre, qui glisse une fois atténué
  private let tvArt = TvArtView()
  private let padArt = NoControllerArtView()
  private let titleLabel = UILabel()
  private let subtitle = UILabel()
  private let dimLine = UILabel()
  private let phoneButton = UIButton(type: .system)
  private var statusTimer: Timer?
  private var dimTimer: Timer?
  private var routeObserver: NSObjectProtocol?
  private var dimmed = false

  static let ink = UIColor(red: 10 / 255, green: 10 / 255, blue: 12 / 255, alpha: 1)

  // Figtree est enregistrée par expo-font au démarrage de l'app ; police du système si elle manque.
  static func figtree(_ weight: String, _ size: CGFloat, fallback: UIFont.Weight) -> UIFont {
    UIFont(name: "Figtree-\(weight)", size: size) ?? .systemFont(ofSize: size, weight: fallback)
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black

    content.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(content)

    batteryIcon.tintColor = UIColor(white: 1, alpha: 0.85)
    batteryIcon.contentMode = .scaleAspectFit
    batteryIcon.preferredSymbolConfiguration = UIImage.SymbolConfiguration(pointSize: 13, weight: .regular)
    batteryLabel.font = Self.figtree("Medium", 13, fallback: .medium)
    batteryLabel.textColor = UIColor(white: 1, alpha: 0.85)
    clockLabel.font = Self.figtree("SemiBold", 14, fallback: .semibold)
    clockLabel.textColor = .white
    battery.addArrangedSubview(batteryIcon)
    battery.addArrangedSubview(batteryLabel)
    battery.spacing = 6
    battery.alignment = .center
    statusRow.addArrangedSubview(battery)
    statusRow.addArrangedSubview(clockLabel)
    statusRow.spacing = 14
    statusRow.alignment = .center

    titleLabel.textColor = .white
    titleLabel.textAlignment = .center
    subtitle.font = Self.figtree("Regular", 14, fallback: .regular)
    subtitle.textColor = UIColor(white: 1, alpha: 0.74)
    subtitle.textAlignment = .center
    dimLine.font = Self.figtree("SemiBold", 14, fallback: .semibold)
    dimLine.textColor = UIColor(white: 1, alpha: 0.74)
    dimLine.textAlignment = .center

    var config = UIButton.Configuration.filled()
    config.baseBackgroundColor = .white
    config.baseForegroundColor = Self.ink
    config.cornerStyle = .capsule
    config.image = UIImage(systemName: "iphone.landscape") ?? UIImage(systemName: "iphone")
    config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 15, weight: .semibold)
    config.imagePadding = 10
    config.contentInsets = NSDirectionalEdgeInsets(top: 0, leading: 16, bottom: 0, trailing: 22)
    var title = AttributedString("Play on iPhone")
    title.font = Self.figtree("Bold", 15, fallback: .bold)
    config.attributedTitle = title
    phoneButton.configuration = config
    phoneButton.addAction(UIAction { _ in
      // L'interface quitte ce contrôleur : au tour suivant, pas pendant son propre toucher.
      DispatchQueue.main.async { TvDisplay.shared.playOnPhone() }
    }, for: .touchUpInside)

    for v in [tvArt, padArt, titleLabel, subtitle, dimLine, phoneButton] as [UIView] { block.addArrangedSubview(v) }
    block.axis = .vertical
    block.alignment = .center
    block.setCustomSpacing(18, after: tvArt)
    block.setCustomSpacing(18, after: padArt)
    block.setCustomSpacing(4, after: titleLabel)
    block.setCustomSpacing(22, after: subtitle)

    for v in [statusRow, block] as [UIView] {
      v.translatesAutoresizingMaskIntoConstraints = false
      content.addSubview(v)
    }
    NSLayoutConstraint.activate([
      content.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      content.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      content.topAnchor.constraint(equalTo: view.topAnchor),
      content.bottomAnchor.constraint(equalTo: view.bottomAnchor),
      statusRow.centerYAnchor.constraint(equalTo: content.topAnchor, constant: 30),
      statusRow.trailingAnchor.constraint(equalTo: content.trailingAnchor, constant: -56),
      block.centerXAnchor.constraint(equalTo: content.centerXAnchor),
      block.centerYAnchor.constraint(equalTo: content.centerYAnchor),
      block.widthAnchor.constraint(lessThanOrEqualTo: content.widthAnchor, constant: -112),
      tvArt.widthAnchor.constraint(equalToConstant: 132),
      tvArt.heightAnchor.constraint(equalToConstant: 92),
      padArt.widthAnchor.constraint(equalToConstant: 64),
      padArt.heightAnchor.constraint(equalToConstant: 40),
      phoneButton.heightAnchor.constraint(equalToConstant: 44),
    ])

    let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
    tap.cancelsTouchesInView = false
    view.addGestureRecognizer(tap)

    // Câble ou AirPlay : la phrase suit la sortie du son.
    routeObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
    ) { [weak self] _ in self?.refresh() }

    UIDevice.current.isBatteryMonitoringEnabled = true
    updateStatus()
    wake()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    statusTimer?.invalidate()
    statusTimer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in self?.updateStatus() }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    statusTimer?.invalidate()
    statusTimer = nil
    dimTimer?.invalidate()
    dimTimer = nil
  }

  deinit {
    if let observer = routeObserver { NotificationCenter.default.removeObserver(observer) }
  }

  @objc private func tapped() {
    wake()
  }

  // Écran allumé ; il s'atténuera dans 10 s (seulement avec la manette : sans elle, il y a un bouton à voir).
  private func wake() {
    dimmed = false
    block.layer.removeAnimation(forKey: "drift")
    refresh()
    UIView.animate(withDuration: 0.3) { self.content.alpha = 1 }
    dimTimer?.invalidate()
    dimTimer = nil
    guard controllerConnected else { return }
    dimTimer = Timer.scheduledTimer(withTimeInterval: 10, repeats: false) { [weak self] _ in self?.dim() }
  }

  private func dim() {
    guard controllerConnected else { return }
    dimmed = true
    refresh()
    UIView.animate(withDuration: 1.2) { self.content.alpha = 0.34 }
    // Aller-retour de 40 s, quelques dizaines de points : à peine visible, mais aucun pixel ne reste allumé au même
    // endroit pendant toute une partie.
    let drift = CAKeyframeAnimation(keyPath: "transform.translation")
    drift.values = [CGSize.zero, CGSize(width: -34, height: -18), CGSize(width: 30, height: 14), CGSize.zero].map { NSValue(cgSize: $0) }
    drift.keyTimes = [0, 0.25, 0.75, 1]
    drift.timingFunctions = Array(repeating: CAMediaTimingFunction(name: .easeInEaseOut), count: 3)
    drift.duration = 40
    drift.repeatCount = .infinity
    block.layer.add(drift, forKey: "drift")
  }

  private func refresh() {
    let playing = controllerConnected
    tvArt.isHidden = !playing
    padArt.isHidden = playing
    titleLabel.text = playing ? "Playing on TV" : "No controller"
    titleLabel.font = Self.figtree("ExtraBold", playing ? 28 : 26, fallback: .heavy)
    subtitle.text = playing ? howBack() : "Turn one on to keep playing on the TV"
    phoneButton.isHidden = playing
    subtitle.isHidden = playing && dimmed
    dimLine.isHidden = !(playing && dimmed)
    statusRow.isHidden = dimmed
  }

  // AirPlay ou câble, d'après la sortie du son ; une phrase pour les deux si elle ne le dit pas (son sur AirPods…).
  private func howBack() -> String {
    let ports = AVAudioSession.sharedInstance().currentRoute.outputs.map { $0.portType }
    if ports.contains(.HDMI) { return "Unplug the cable to play here" }
    if ports.contains(.airPlay) { return "Stop Screen Mirroring to play here" }
    return "Disconnect the TV to play here"
  }

  // Même format que l'app (src/ui/device.ts, useClock) : « 21:04 », ou « 9:04 PM » sans 24-hour clock.
  private func updateStatus() {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = clock24 ? "H:mm" : "h:mm a"
    let clock = formatter.string(from: Date())
    clockLabel.text = clock
    let device = UIDevice.current
    let level = device.batteryLevel
    let charging = device.batteryState == .charging || device.batteryState == .full
    if level >= 0 {
      let percent = "\(Int((level * 100).rounded()))%"
      batteryLabel.text = percent
      batteryIcon.image = UIImage(systemName: Self.batterySymbol(level: level, charging: charging))
      battery.isHidden = false
      dimLine.text = "\(clock) · \(percent)"
    } else {
      battery.isHidden = true
      dimLine.text = clock
    }
  }

  private static func batterySymbol(level: Float, charging: Bool) -> String {
    if charging { return "battery.100.bolt" }
    switch level {
    case 0.875...: return "battery.100"
    case 0.625...: return "battery.75"
    case 0.375...: return "battery.50"
    case 0.125...: return "battery.25"
    default: return "battery.0"
    }
  }

  override var prefersStatusBarHidden: Bool { true }
  override var prefersHomeIndicatorAutoHidden: Bool { true }
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .landscape }
}

// Télé au trait avec le logo dedans (132 × 92, maquette « iPhone · au repos »).
final class TvArtView: UIView {
  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    backgroundColor = .clear
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func draw(_ rect: CGRect) {
    let screen = UIBezierPath(roundedRect: CGRect(x: 6, y: 4, width: 120, height: 70), cornerRadius: 9)
    screen.lineWidth = 1.6
    UIColor(white: 1, alpha: 0.85).setStroke()
    screen.stroke()
    let stand = UIBezierPath()
    stand.move(to: CGPoint(x: 50, y: 88))
    stand.addLine(to: CGPoint(x: 82, y: 88))
    stand.move(to: CGPoint(x: 66, y: 74))
    stand.addLine(to: CGPoint(x: 66, y: 88))
    stand.lineWidth = 1.6
    stand.lineCapStyle = .round
    UIColor(white: 1, alpha: 0.6).setStroke()
    stand.stroke()
    LogoDrawing.draw(in: CGRect(x: 52, y: 25, width: 28, height: 28))
  }
}

// Logo de l'app (assets/brand/logo-icone.svg) : carré orange arrondi, manette blanche, yeux en découpes orange.
enum LogoDrawing {
  static let orange = UIColor(red: 1, green: 90 / 255, blue: 31 / 255, alpha: 1)

  static func draw(in frame: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    context.saveGState()
    context.translateBy(x: frame.minX, y: frame.minY)
    let k = frame.width / 100
    context.scaleBy(x: k, y: k)
    orange.setFill()
    UIBezierPath(roundedRect: CGRect(x: 0, y: 0, width: 100, height: 100), cornerRadius: 22.4).fill()
    // Manette à 74 % autour de (50, 52), comme dans le SVG : translate(50 52) scale(0.74) translate(-50 -51).
    context.translateBy(x: 50, y: 52)
    context.scaleBy(x: 0.74, y: 0.74)
    context.translateBy(x: -50, y: -51)
    let pad = UIBezierPath()
    pad.move(to: CGPoint(x: 20, y: 34))
    pad.addCurve(to: CGPoint(x: 34, y: 22), controlPoint1: CGPoint(x: 20, y: 26), controlPoint2: CGPoint(x: 26, y: 22))
    pad.addLine(to: CGPoint(x: 66, y: 22))
    pad.addCurve(to: CGPoint(x: 80, y: 34), controlPoint1: CGPoint(x: 74, y: 22), controlPoint2: CGPoint(x: 80, y: 26))
    pad.addLine(to: CGPoint(x: 86, y: 64))
    pad.addCurve(to: CGPoint(x: 74, y: 80), controlPoint1: CGPoint(x: 88, y: 74), controlPoint2: CGPoint(x: 82, y: 80))
    pad.addCurve(to: CGPoint(x: 61, y: 70), controlPoint1: CGPoint(x: 68, y: 80), controlPoint2: CGPoint(x: 64, y: 76))
    pad.addLine(to: CGPoint(x: 58, y: 64))
    pad.addLine(to: CGPoint(x: 42, y: 64))
    pad.addLine(to: CGPoint(x: 39, y: 70))
    pad.addCurve(to: CGPoint(x: 26, y: 80), controlPoint1: CGPoint(x: 36, y: 76), controlPoint2: CGPoint(x: 32, y: 80))
    pad.addCurve(to: CGPoint(x: 14, y: 64), controlPoint1: CGPoint(x: 18, y: 80), controlPoint2: CGPoint(x: 12, y: 74))
    pad.close()
    UIColor.white.setFill()
    pad.fill()
    orange.setFill()
    UIBezierPath(roundedRect: CGRect(x: 53, y: 34, width: 6, height: 13), cornerRadius: 3).fill()
    UIBezierPath(roundedRect: CGRect(x: 63, y: 34, width: 6, height: 13), cornerRadius: 3).fill()
    context.restoreGState()
  }
}

// Manette barrée (64 × 40, maquette « iPhone · sans manette »), d'après l'icône manette de l'app (viewBox 24 × 15).
final class NoControllerArtView: UIView {
  override init(frame: CGRect) {
    super.init(frame: frame)
    isOpaque = false
    backgroundColor = .clear
  }

  required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext() else { return }
    let k = bounds.width / 24
    context.scaleBy(x: k, y: k)
    let pad = UIBezierPath()
    pad.move(to: CGPoint(x: 5.5, y: 1.5))
    pad.addLine(to: CGPoint(x: 18.5, y: 1.5))
    pad.addArc(withCenter: CGPoint(x: 18.5, y: 5), radius: 3.5, startAngle: -.pi / 2, endAngle: 0, clockwise: true)
    pad.addLine(to: CGPoint(x: 22.8, y: 10.6))
    pad.addQuadCurve(to: CGPoint(x: 18.6, y: 12.5), controlPoint: CGPoint(x: 22.6, y: 14))
    pad.addLine(to: CGPoint(x: 16, y: 9.5))
    pad.addLine(to: CGPoint(x: 8, y: 9.5))
    pad.addLine(to: CGPoint(x: 5.4, y: 12.5))
    pad.addQuadCurve(to: CGPoint(x: 1.2, y: 10.6), controlPoint: CGPoint(x: 1.4, y: 14))
    pad.addLine(to: CGPoint(x: 2, y: 5))
    pad.addArc(withCenter: CGPoint(x: 5.5, y: 5), radius: 3.5, startAngle: .pi, endAngle: -.pi / 2, clockwise: true)
    pad.close()
    pad.move(to: CGPoint(x: 6.5, y: 5.5))
    pad.addLine(to: CGPoint(x: 9.5, y: 5.5))
    pad.move(to: CGPoint(x: 8, y: 4))
    pad.addLine(to: CGPoint(x: 8, y: 7))
    pad.lineWidth = 0.7
    pad.lineCapStyle = .round
    pad.lineJoinStyle = .round
    UIColor(white: 1, alpha: 0.8).setStroke()
    pad.stroke()
    UIColor(white: 1, alpha: 0.8).setFill()
    UIBezierPath(ovalIn: CGRect(x: 15.1, y: 4.6, width: 0.8, height: 0.8)).fill()
    UIBezierPath(ovalIn: CGRect(x: 17.1, y: 6.6, width: 0.8, height: 0.8)).fill()
    let slash = UIBezierPath()
    slash.move(to: CGPoint(x: 3, y: 13.5))
    slash.addLine(to: CGPoint(x: 21, y: 1))
    slash.lineWidth = 0.8
    slash.lineCapStyle = .round
    UIColor(red: 1, green: 138 / 255, blue: 115 / 255, alpha: 1).setStroke()
    slash.stroke()
  }
}
