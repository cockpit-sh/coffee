class Coffee < Formula
  desc "Personal terminal start page: weather, local git streak, and Hacker News"
  homepage "https://cockpitdev.surge.sh/coffee"
  url "https://github.com/cockpit-sh/coffee/archive/refs/tags/v1.0.1.tar.gz"
  sha256 "PLACEHOLDER"
  license "MIT"
  depends_on "node"

  def install
    bin.install "bin/coffee.js" => "coffee"
  end

  test do
    assert_match "coffee", shell_output("#{bin}/coffee --version")
  end
end
