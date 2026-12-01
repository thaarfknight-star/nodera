fn main() {
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        res.set_icon("../../assets/brand/nodera.ico");
        res.set("ProductName", "Nodera");
        res.set("FileDescription", "Nodera — Think. Connect. Visualize.");
        let _ = res.compile();
    }
}
